import { describe, expect, test } from "bun:test";
import {
  aiGatewayFailureMessage,
  buildAiDirectProviderRequest,
  createAiGenerationStreamNormalizer,
  describeAiProviderHttpFailure,
  extractAiDirectStreamDelta,
} from "./ai-generation.ts";

const prepared = {
  provider: "openai-compatible",
  baseUrl: "https://integrate.api.nvidia.com/v1",
  apiKey: "secret-key",
  modelId: "meta/llama-3.1-70b-instruct",
  system: "System",
  prompt: "Note content",
  maxOutputTokens: 4096,
  resultBoundary: { start: "<edgeever-result-abc>", end: "</edgeever-result-abc>" },
};

describe("direct AI provider requests", () => {
  test("builds an OpenAI-compatible streaming chat completion", () => {
    const request = buildAiDirectProviderRequest(prepared);
    expect(request.url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
    expect(request.headers.authorization).toBe("Bearer secret-key");
    const body = JSON.parse(request.body);
    expect(body.stream).toBe(true);
    expect(body.model).toBe("meta/llama-3.1-70b-instruct");
    expect(body.messages[0]).toEqual({ role: "system", content: "System" });
    expect(body.tools).toBeUndefined();
  });

  test("builds Anthropic and Google streaming requests", () => {
    const anthropic = buildAiDirectProviderRequest({ ...prepared, provider: "anthropic", baseUrl: "https://api.anthropic.com/v1" });
    expect(anthropic.url).toBe("https://api.anthropic.com/v1/messages");
    expect(anthropic.headers["x-api-key"]).toBe("secret-key");
    expect(JSON.parse(anthropic.body).stream).toBe(true);

    const google = buildAiDirectProviderRequest({
      ...prepared,
      provider: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      modelId: "models/gemini-2.5-flash",
    });
    expect(google.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse");
    expect(google.headers["x-goog-api-key"]).toBe("secret-key");
  });

  test("extracts text deltas from OpenAI, Anthropic, and Google payloads", () => {
    expect(extractAiDirectStreamDelta("openai-compatible", {
      choices: [{ delta: { content: "Hello" } }],
    }).text).toBe("Hello");
    expect(extractAiDirectStreamDelta("anthropic", {
      delta: { text: "Hi" },
    }).text).toBe("Hi");
    expect(extractAiDirectStreamDelta("google", {
      candidates: [{ content: { parts: [{ text: "Hey" }] } }],
    }).text).toBe("Hey");
  });

  test("still strips result boundaries while streaming", () => {
    const normalizer = createAiGenerationStreamNormalizer(prepared.resultBoundary);
    const output = [
      normalizer.push("preamble\n<edgeever-result-abc>\nVisible"),
      normalizer.push(" text</edgeever-result-abc>\npost"),
      normalizer.finish(),
    ].join("");
    expect(output).toBe("Visible text");
  });
});

describe("describeAiProviderHttpFailure", () => {
  test("extracts the gateway message from New API and official vendor shapes", () => {
    expect(describeAiProviderHttpFailure(503, JSON.stringify({
      error: { code: "", message: "分组 svip 下模型 GLM-5.3-Flash 无可用渠道", type: "new_api_error" },
    }))).toBe("HTTP 503: 分组 svip 下模型 GLM-5.3-Flash 无可用渠道");
    expect(describeAiProviderHttpFailure(400, JSON.stringify({
      type: "error",
      error: { type: "invalid_request_error", message: "max_tokens: Field required" },
    }))).toBe("HTTP 400: max_tokens: Field required");
    expect(describeAiProviderHttpFailure(429, JSON.stringify({ detail: "rate limited" }))).toBe("HTTP 429: rate limited");
  });

  test("falls back to the redacted body and redacts keys in JSON strings", () => {
    expect(describeAiProviderHttpFailure(502, "<html>bad gateway</html>")).toBe("HTTP 502: <html>bad gateway</html>");
    expect(describeAiProviderHttpFailure(500, '{"note":"Authorization: Bearer sk-secret-1"}'))
      .toBe('HTTP 500: {"note":"Authorization: Bearer [redacted]"}');
    expect(describeAiProviderHttpFailure(500, JSON.stringify({ error: { message: "denied", token: "Bearer sk-secret-2" } })))
      .toBe("HTTP 500: denied");
  });

  test("keeps the status-only sentence when the body is empty", () => {
    expect(describeAiProviderHttpFailure(503, "")).toBe("The AI provider responded with HTTP 503.");
    expect(describeAiProviderHttpFailure(503, "   ")).toBe("The AI provider responded with HTTP 503.");
  });

  test("truncates very long bodies and falls back to raw JSON without a message", () => {
    expect(describeAiProviderHttpFailure(502, "x".repeat(1500))).toBe(`HTTP 502: ${"x".repeat(1000)}`);
    expect(describeAiProviderHttpFailure(500, JSON.stringify({ upstream: "one-api" }))).toBe('HTTP 500: {"upstream":"one-api"}');
  });
});

describe("aiGatewayFailureMessage", () => {
  test("returns the message-only redacted detail for companion diagnostics", () => {
    expect(aiGatewayFailureMessage('{"error":{"message":"分组 svip 下模型 glm-5.3-flash 无可用渠道"}}'))
      .toBe("分组 svip 下模型 glm-5.3-flash 无可用渠道");
    expect(aiGatewayFailureMessage("upstream timed out")).toBe("upstream timed out");
  });

  test("returns null when the body carries nothing usable", () => {
    expect(aiGatewayFailureMessage("")).toBeNull();
    expect(aiGatewayFailureMessage("   ")).toBeNull();
  });
});
