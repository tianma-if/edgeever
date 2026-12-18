import type { AiPreparedTagSuggestions, AiPreparedTextGeneration } from "@edgeever/shared";
import { describeAiProviderHttpFailure, mergeAiRequestHeaders, parseAiRequestHeaders } from "@edgeever/shared/ai-generation";
import { finalizeAiTagSuggestions, parseAiTagSuggestionNames } from "@edgeever/shared/ai-tag-suggestions";

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" ? value as Record<string, unknown> : null;

export const isProvider = (value: unknown): value is AiPreparedTextGeneration["provider"] =>
  value === "openai-compatible" || value === "anthropic" || value === "google";

export const parsePreparedAiText = (value: unknown): AiPreparedTextGeneration | null => {
  const record = asRecord(value);
  if (
    !record
    || !isProvider(record.provider)
    || typeof record.baseUrl !== "string"
    || typeof record.apiKey !== "string"
    || typeof record.modelId !== "string"
    || typeof record.system !== "string"
    || typeof record.prompt !== "string"
    || typeof record.maxOutputTokens !== "number"
  ) {
    return null;
  }
  const requestHeaders = parseAiRequestHeaders(record.requestHeaders);
  return {
    provider: record.provider,
    baseUrl: record.baseUrl,
    apiKey: record.apiKey,
    modelId: record.modelId,
    system: record.system,
    prompt: record.prompt,
    maxOutputTokens: record.maxOutputTokens,
    ...(typeof record.temperature === "number" ? { temperature: record.temperature } : {}),
    ...(requestHeaders ? { requestHeaders } : {}),
  };
};

export const parsePreparedTagSuggestions = (value: unknown): AiPreparedTagSuggestions | null => {
  const prepared = parsePreparedAiText(value);
  const record = asRecord(value);
  const canonical = asRecord(record?.canonicalTags);
  if (!prepared || !record || !Array.isArray(record.currentTags) || !canonical) return null;
  if (!record.currentTags.every((tag) => typeof tag === "string")) return null;
  const canonicalTags = Object.fromEntries(
    Object.entries(canonical).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  return { ...prepared, currentTags: record.currentTags, canonicalTags };
};

export const suggestionsFromDirectText = (
  text: string,
  prepared: AiPreparedTagSuggestions,
) => finalizeAiTagSuggestions(parseAiTagSuggestionNames(text), prepared.currentTags, prepared.canonicalTags);

const extractProviderText = (provider: AiPreparedTextGeneration["provider"], payload: unknown): string => {
  const record = asRecord(payload);
  if (!record) return "";

  if (provider === "anthropic") {
    const content = Array.isArray(record.content) ? record.content : [];
    return content
      .map((part) => {
        const item = asRecord(part);
        return item?.type === "text" && typeof item.text === "string" ? item.text : "";
      })
      .join("");
  }

  if (provider === "google") {
    const candidates = Array.isArray(record.candidates) ? record.candidates : [];
    const first = asRecord(candidates[0]);
    const content = asRecord(first?.content);
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    return parts
      .map((part) => {
        const item = asRecord(part);
        return typeof item?.text === "string" ? item.text : "";
      })
      .join("");
  }

  const choices = Array.isArray(record.choices) ? record.choices : [];
  const first = asRecord(choices[0]);
  const message = asRecord(first?.message);
  if (typeof message?.content === "string") return message.content;
  if (Array.isArray(message?.content)) {
    return message.content
      .map((part) => {
        const item = asRecord(part);
        return typeof item?.text === "string" ? item.text : "";
      })
      .join("");
  }
  return "";
};

/**
 * Pure-fetch single-shot text generation for lightweight clients (mobile).
 * Avoids pulling the Vercel AI SDK and provider packages into Metro's bundle.
 */
export const generateDirectAiTextFetch = async (
  prepared: AiPreparedTextGeneration,
  options: { fetch: typeof fetch; signal?: AbortSignal },
): Promise<string> => {
  const baseUrl = prepared.baseUrl.replace(/\/+$/, "");
  let url: string;
  let headers: Record<string, string>;
  let body: Record<string, unknown>;

  if (prepared.provider === "anthropic") {
    url = `${baseUrl}/messages`;
    headers = mergeAiRequestHeaders({
      "content-type": "application/json",
      "x-api-key": prepared.apiKey,
      "anthropic-version": "2023-06-01",
    }, prepared.requestHeaders);
    body = {
      model: prepared.modelId,
      max_tokens: prepared.maxOutputTokens,
      system: prepared.system,
      messages: [{ role: "user", content: prepared.prompt }],
      ...(prepared.temperature == null ? {} : { temperature: prepared.temperature }),
    };
  } else if (prepared.provider === "google") {
    const modelId = prepared.modelId.replace(/^models\//, "");
    url = `${baseUrl}/models/${encodeURIComponent(modelId)}:generateContent`;
    headers = mergeAiRequestHeaders({
      "content-type": "application/json",
      "x-goog-api-key": prepared.apiKey,
    }, prepared.requestHeaders);
    body = {
      system_instruction: { parts: [{ text: prepared.system }] },
      contents: [{ role: "user", parts: [{ text: prepared.prompt }] }],
      generationConfig: {
        maxOutputTokens: prepared.maxOutputTokens,
        ...(prepared.temperature == null ? {} : { temperature: prepared.temperature }),
      },
    };
  } else {
    url = `${baseUrl}/chat/completions`;
    headers = mergeAiRequestHeaders({
      "content-type": "application/json",
      authorization: `Bearer ${prepared.apiKey}`,
    }, prepared.requestHeaders);
    body = {
      model: prepared.modelId,
      max_tokens: prepared.maxOutputTokens,
      messages: [
        { role: "system", content: prepared.system },
        { role: "user", content: prepared.prompt },
      ],
      ...(prepared.temperature == null ? {} : { temperature: prepared.temperature }),
    };
  }

  const response = await options.fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    throw new Error(describeAiProviderHttpFailure(response.status, raw));
  }

  return extractProviderText(prepared.provider, await response.json());
};
