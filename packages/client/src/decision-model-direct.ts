import type {
  AiNotebookClassificationInput,
  AiNotebookClassificationResult,
  AiPreparedDecisionModel,
} from "@edgeever/shared";
import {
  isAiDecisionModelProviderId,
  decisionModelHeaders,
  decisionModelSystemOneUrl,
  buildDecisionModelNotebookClassificationRequest,
  parseAiNotebookClassification,
} from "@edgeever/shared";
import { ApiRequestError } from "./request-transport";

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

export const parsePreparedDecisionModel = (value: unknown): AiPreparedDecisionModel | null => {
  const record = asRecord(value);
  if (!record) return null;
  const provider = record.provider;
  if (
    !isAiDecisionModelProviderId(provider)
    || record.protocol !== "system-one"
    || typeof record.baseUrl !== "string"
    || !record.baseUrl.trim()
    || typeof record.apiKey !== "string"
    || !record.apiKey.trim()
    || typeof record.modelId !== "string"
    || !record.modelId.trim()
  ) return null;
  return {
    provider,
    protocol: "system-one",
    baseUrl: record.baseUrl.trim().replace(/\/+$/, ""),
    apiKey: record.apiKey.trim(),
    modelId: record.modelId.trim(),
  };
};

const readErrorText = async (response: Response) => {
  try {
    const body = asRecord(await response.json());
    const error = asRecord(body?.error);
    if (typeof error?.message === "string" && error.message.trim()) return error.message.trim();
    if (typeof body?.detail === "string" && body.detail.trim()) return body.detail.trim();
    if (typeof body?.message === "string" && body.message.trim()) return body.message.trim();
  } catch {}
  return response.statusText || "Decision model request failed.";
};

const decisionErrorCode = (status: number) => {
  if (status === 401 || status === 403) return "decision_model_credentials_rejected";
  if (status === 429) return "decision_model_rate_limited";
  if (status === 400 || status === 413 || status === 422) return "decision_model_request_rejected";
  return "decision_model_request_failed";
};

const fetchDecisionModel = async (fetchImpl: typeof fetch, url: string, init: RequestInit) => {
  try {
    return await fetchImpl(url, { ...init, credentials: "omit", redirect: "error" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiRequestError("Could not reach the decision model service.", 502, "decision_model_network_failed");
  }
};

export const classifyNotebookWithDecisionModelDirect = async (
  prepared: AiPreparedDecisionModel,
  input: AiNotebookClassificationInput,
  options: { fetch: typeof fetch; signal?: AbortSignal },
): Promise<AiNotebookClassificationResult> => {
  let built;
  try {
    built = buildDecisionModelNotebookClassificationRequest(input);
  } catch (error) {
    throw new ApiRequestError("Invalid notebook candidates.", 400, error instanceof Error ? error.message : "decision_model_request_rejected");
  }
  const request = {
    model: prepared.modelId,
    state: built.request.state,
    questions: built.request.questions,
  };
  const response = await fetchDecisionModel(options.fetch, decisionModelSystemOneUrl(prepared.baseUrl), {
    method: "POST",
    headers: decisionModelHeaders(prepared.provider, prepared.apiKey),
    body: JSON.stringify(request),
    signal: options.signal,
  });
  if (!response.ok) {
    throw new ApiRequestError(await readErrorText(response), response.status, decisionErrorCode(response.status));
  }
  let payload: unknown;
  try { payload = await response.json(); } catch {
    throw new ApiRequestError("The decision model response was not valid JSON.", 502, "decision_model_invalid_response");
  }
  const parsed = parseAiNotebookClassification(payload, built.notebookIds);
  if (!parsed) throw new ApiRequestError("Invalid notebook choice.", 502, "decision_model_invalid_response");
  const record = asRecord(payload)!;
  return {
    ...parsed,
    model: typeof record.model === "string" && record.model.trim() ? record.model : prepared.modelId,
  };
};

export const testDecisionModelConnectionDirect = async (
  prepared: AiPreparedDecisionModel,
  options: { fetch: typeof fetch; signal?: AbortSignal },
) => {
  await classifyNotebookWithDecisionModelDirect(prepared, {
    title: "Schedule a meeting", contentMarkdown: "Project planning with colleagues",
    notebooks: [{ id: "work", path: "Work" }, { id: "food", path: "Recipes" }],
  }, options);
  return { ok: true as const };
};
