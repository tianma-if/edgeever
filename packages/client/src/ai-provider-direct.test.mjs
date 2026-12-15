import { describe, expect, test } from "bun:test";
import { discoverAiModels } from "./ai-provider-direct.ts";

describe("discoverAiModels", () => {
  const config = {
    provider: "openai-compatible",
    baseUrl: "https://ai.example:91/v1",
    apiKey: "gw-key",
  };

  test("maps gateway model lists onto id/display-name pairs", async () => {
    const models = await discoverAiModels(config, async (url, init) => {
      expect(String(url)).toBe("https://ai.example:91/v1/models");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer gw-key");
      return Response.json({
        data: [
          { id: "glm-5.3-flash", display_name: "GLM 5.3 Flash" },
          { id: "glm-5.3-flash" },
          { id: "gpt-6-luna" },
        ],
      });
    });
    expect(models).toEqual([
      { modelId: "glm-5.3-flash", displayName: "GLM 5.3 Flash" },
      { modelId: "gpt-6-luna", displayName: "gpt-6-luna" },
    ]);
  });

  test("surfaces the gateway's own error body with the status code", async () => {
    const failure = discoverAiModels(config, async () => new Response(
      JSON.stringify({ error: { message: "分组 svip 下模型 GLM-5.3-Flash 无可用渠道", type: "new_api_error" } }),
      { status: 503, headers: { "content-type": "application/json" } },
    ));
    await expect(failure).rejects.toThrow("HTTP 503: 分组 svip 下模型 GLM-5.3-Flash 无可用渠道");
  });

  test("falls back to the status-only sentence when the failure body is empty", async () => {
    await expect(discoverAiModels(config, async () => new Response(null, { status: 502 })))
      .rejects.toThrow("The AI provider responded with HTTP 502.");
  });

  test("redacts credentials that a failure body echoes back", async () => {
    await expect(discoverAiModels(config, async () => Response.json({ message: "invalid key Bearer sk-live-secret" }, { status: 401 })))
      .rejects.toThrow("HTTP 401: invalid key Bearer [redacted]");
  });

  test("merges validated requestHeaders without overriding built-in auth headers", async () => {
    const seen = {};
    const models = await discoverAiModels({
      ...config,
      requestHeaders: {
        "X-OpenCode-Session": " ses_models ",
        "cf-aig-authorization": "Bearer cf-gateway",
        authorization: "Bearer replaced",
        "x-api-key": "replaced",
        cookie: "session=secret",
        "x-forwarded-for": "203.0.113.5",
        "sec-fetch-site": "cross-site",
        "cf-connecting-ip": "203.0.113.5",
      },
    }, async (_url, init) => {
      const headers = new Headers(init?.headers);
      for (const [name, value] of headers.entries()) seen[name] = value;
      return Response.json({ data: [{ id: "deepseek-v4.1-flash" }] });
    });
    expect(models).toEqual([{ modelId: "deepseek-v4.1-flash", displayName: "deepseek-v4.1-flash" }]);
    expect(seen["x-opencode-session"]).toBe("ses_models");
    expect(seen["cf-aig-authorization"]).toBe("Bearer cf-gateway");
    expect(seen.authorization).toBe("Bearer gw-key");
    expect(seen.accept).toBe("application/json");
    expect(seen.cookie).toBeUndefined();
    expect(seen["x-forwarded-for"]).toBeUndefined();
    expect(seen["sec-fetch-site"]).toBeUndefined();
    expect(seen["cf-connecting-ip"]).toBeUndefined();
    expect(seen["x-api-key"]).toBeUndefined();
  });

  test("keeps provider-specific headers and strips Google's models/ prefix", async () => {
    await expect(discoverAiModels({ ...config, provider: "anthropic" }, async (_url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("x-api-key")).toBe("gw-key");
      expect(headers.get("anthropic-version")).toBe("2023-06-01");
      return Response.json({ data: [{ id: "claude-haiku-4.5" }] });
    })).resolves.toEqual([{ modelId: "claude-haiku-4.5", displayName: "claude-haiku-4.5" }]);
    await expect(discoverAiModels({ ...config, provider: "google" }, async (_url, init) => {
      expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("gw-key");
      return Response.json({ models: [{ name: "models/gemini-2.5-flash" }] });
    })).resolves.toEqual([{ modelId: "gemini-2.5-flash", displayName: "gemini-2.5-flash" }]);
  });
});
