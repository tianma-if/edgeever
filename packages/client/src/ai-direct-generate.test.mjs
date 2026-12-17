import { describe, expect, test } from "bun:test";
import { createEdgeEverClient } from "./index.ts";
import {
  enrichAiProviderCallError,
  generateDirectAiText,
  generateDirectDiscoveryOutput,
  parsePreparedAiText,
  parsePreparedDiscovery,
  parsePreparedTagSuggestions,
  suggestionsFromDirectText,
} from "./ai-direct-generate.ts";

describe("direct text request headers", () => {
  const preparedText = {
    provider: "openai-compatible",
    baseUrl: "https://opencode.ai/inference/go/openai/v1",
    apiKey: "model-key",
    modelId: "deepseek-v4.1-flash",
    system: "Translate",
    prompt: "hello",
    maxOutputTokens: 100,
  };

  test("parsePreparedAiText and parsePreparedDiscovery copy validated requestHeaders", () => {
    expect(parsePreparedAiText({
      ...preparedText,
      requestHeaders: { "X-OpenCode-Session": " ses_text " },
    })?.requestHeaders).toEqual({ "x-opencode-session": "ses_text" });
    const withoutHeaders = parsePreparedAiText(preparedText);
    expect(withoutHeaders && "requestHeaders" in withoutHeaders).toBe(false);
    expect(parsePreparedAiText({
      ...preparedText,
      requestHeaders: { "x-opencode-session": "ses_text", referer: "https://evil.example" },
    })?.requestHeaders).toBeUndefined();

    const discovery = {
      quiet: false,
      turnId: "turn-1",
      provider: "openai-compatible",
      baseUrl: preparedText.baseUrl,
      apiKey: preparedText.apiKey,
      modelId: preparedText.modelId,
      instructions: "Find discoveries",
      prompt: "Check notes",
      maxOutputTokens: 100,
    };
    expect(parsePreparedDiscovery({
      ...discovery,
      requestHeaders: { "X-OpenCode-Session": " ses_discovery " },
    })?.requestHeaders).toEqual({ "x-opencode-session": "ses_discovery" });
    const discoveryWithoutHeaders = parsePreparedDiscovery(discovery);
    expect(discoveryWithoutHeaders && "requestHeaders" in discoveryWithoutHeaders).toBe(false);
    expect(parsePreparedDiscovery({
      ...discovery,
      requestHeaders: { "x-opencode-session": "ses_discovery", origin: "https://evil.example" },
    })?.requestHeaders).toBeUndefined();
  });

  test("direct text generation sends requestHeaders with the provider request", async () => {
    let providerHeaders;
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      directAiGeneration: true,
      fetch: async () => Response.json({ ...preparedText, requestHeaders: { "x-opencode-session": "ses_text_123" } }),
      providerFetch: async (_url, init) => {
        providerHeaders = new Headers(init.headers);
        return Response.json({ choices: [{ message: { content: "bonjour" } }] });
      },
    });
    const result = await client.pluginAi.generate({ system: "Translate", prompt: "hello", maxOutputTokens: 100 });
    expect(result.text).toBe("bonjour");
    expect(providerHeaders.get("x-opencode-session")).toBe("ses_text_123");
    expect(providerHeaders.get("authorization")).toBe("Bearer model-key");
    expect(providerHeaders.get("content-type")).toBe("application/json");
  });

  test("direct Google text generation filters requestHeaders and keeps built-in auth", async () => {
    let providerHeaders;
    const text = await generateDirectAiText({
      provider: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: "google-model-key",
      modelId: "gemini-2.5-flash",
      system: "Translate",
      prompt: "hello",
      maxOutputTokens: 100,
      requestHeaders: {
        "X-OpenCode-Session": " ses_google ",
        "cf-aig-authorization": "Bearer gateway",
        "x-goog-api-key": "attacker-key",
        authorization: "Bearer attacker",
        "x-api-key": "attacker-api-key",
        cookie: "session=secret",
        "x-forwarded-for": "203.0.113.5",
        "bad\nname": "value",
        "x-bad-value": "bad\nvalue",
      },
    }, {
      fetch: async (_url, init) => {
        providerHeaders = new Headers(init.headers);
        return Response.json({
          candidates: [{ content: { parts: [{ text: "bonjour" }] }, finishReason: "STOP" }],
        });
      },
    });
    expect(text).toBe("bonjour");
    expect(providerHeaders.get("x-opencode-session")).toBe("ses_google");
    expect(providerHeaders.get("cf-aig-authorization")).toBe("Bearer gateway");
    expect(providerHeaders.get("x-goog-api-key")).toBe("google-model-key");
    expect(providerHeaders.has("authorization")).toBe(false);
    expect(providerHeaders.has("x-api-key")).toBe(false);
    expect(providerHeaders.has("cookie")).toBe(false);
    expect(providerHeaders.has("x-forwarded-for")).toBe(false);
    expect(providerHeaders.has("x-bad-value")).toBe(false);
  });

  test("direct discovery generation sends requestHeaders with the provider request", async () => {
    let providerHeaders;
    const prepared = parsePreparedDiscovery({
      quiet: false,
      turnId: "turn-1",
      provider: "openai-compatible",
      baseUrl: preparedText.baseUrl,
      apiKey: preparedText.apiKey,
      modelId: preparedText.modelId,
      instructions: "Find discoveries",
      prompt: "Check notes",
      maxOutputTokens: 100,
      requestHeaders: { "x-opencode-session": "ses_discovery_123" },
    });
    expect(prepared).not.toBeNull();
    const output = await generateDirectDiscoveryOutput(prepared, {
      fetch: async (_url, init) => {
        providerHeaders = new Headers(init.headers);
        return Response.json({
          choices: [{ message: { content: JSON.stringify({ suggestion: null }) }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        });
      },
    });
    expect(output).toEqual({ suggestion: null });
    expect(providerHeaders.get("x-opencode-session")).toBe("ses_discovery_123");
    expect(providerHeaders.get("authorization")).toBe("Bearer model-key");
  });
});

describe("direct tag suggestions", () => {
  test("prepares on the instance then calls the model provider", async () => {
    const urls = [];
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      token: "user-token",
      directAiGeneration: true,
      fetch: async (url, init) => {
        urls.push({ url: String(url), method: init?.method ?? "GET" });
        if (String(url).endsWith("/tag-suggestions/prepare")) {
          return new Response(JSON.stringify({
            provider: "openai-compatible",
            baseUrl: "https://openrouter.ai/api/v1",
            apiKey: "or-key",
            modelId: "openai/gpt-4o-mini",
            system: "Suggest tags",
            prompt: "Note",
            maxOutputTokens: 300,
            temperature: 0,
            currentTags: ["Current"],
            canonicalTags: { react: "React" },
          }), { headers: { "content-type": "application/json" } });
        }
        throw new Error(`unexpected instance ${url}`);
      },
      providerFetch: async () => new Response(JSON.stringify({
        choices: [{ message: { content: "<edgeever-tags>\nReact\nnew-topic\n</edgeever-tags>" } }],
      }), { headers: { "content-type": "application/json" } }),
    });
    const result = await client.suggestAiTags({ title: "Note", contentMarkdown: "Body", currentTags: ["Current"] });
    expect(urls[0].url).toBe("https://notes.example/api/v1/ai/tag-suggestions/prepare");
    expect(urls.some((call) => call.url.endsWith("/tag-suggestions") && !call.url.endsWith("/prepare"))).toBe(false);
    expect(result.suggestions).toEqual([
      { name: "React", existing: true },
      { name: "new-topic", existing: false },
    ]);
  });

  test("browser tag suggestions report blocked direct access without instance generation", async () => {
 const paths=[];let calls=0;
 const client=createEdgeEverClient({fetch:async url=>{paths.push(String(url));return Response.json({provider:"openai-compatible",baseUrl:"https://model.example/v1",apiKey:"key",modelId:"model",system:"tags",prompt:"Body",maxOutputTokens:32,currentTags:[],canonicalTags:{}});},providerFetch:async()=>{calls++;throw new TypeError("Failed to fetch");}});
 await expect(client.suggestAiTags({title:"Note",contentMarkdown:"Body",currentTags:[]})).rejects.toThrow();
 expect(paths).toEqual(["/api/v1/ai/tag-suggestions/prepare"]);expect(calls).toBe(1);
});

  test("maps prepared tag output onto canonical names", () => {
    const prepared = parsePreparedTagSuggestions({
      provider: "openai-compatible",
      baseUrl: "https://api.example/v1",
      apiKey: "k",
      modelId: "m",
      system: "s",
      prompt: "p",
      maxOutputTokens: 300,
      currentTags: ["Current"],
      canonicalTags: { react: "React" },
    });
    expect(suggestionsFromDirectText("<edgeever-tags>\nreact\nCurrent\nfresh\n</edgeever-tags>", prepared))
      .toEqual([{ name: "React", existing: true }, { name: "fresh", existing: false }]);
  });
});

describe("enrichAiProviderCallError", () => {
  test("rewraps gateway errors with the full response body detail", () => {
    const original = Object.assign(new Error("Service Unavailable"), {
      statusCode: 503,
      responseBody: '{"error":{"message":"分组 svip 下模型 GLM-5.3-Flash 无可用渠道","type":"new_api_error"}}',
    });
    const enriched = enrichAiProviderCallError(original);
    expect(enriched).toBeInstanceOf(Error);
    expect(enriched.message).toBe("HTTP 503: 分组 svip 下模型 GLM-5.3-Flash 无可用渠道");
    expect(enriched.cause).toBe(original);
  });

  test("falls back to the redacted body and keeps unrelated errors untouched", () => {
    const rawBody = Object.assign(new Error("Bad Request"), { statusCode: 400, responseBody: '{"upstream key":"Bearer sk-secret-token-123"}' });
    expect(enrichAiProviderCallError(rawBody).message).toBe("HTTP 400: {\"upstream key\":\"Bearer [redacted]\"}");
    const plain = new Error("This operation was aborted");
    expect(enrichAiProviderCallError(plain)).toBe(plain);
    const missingBody = Object.assign(new Error("x"), { statusCode: 503 });
    expect(enrichAiProviderCallError(missingBody)).toBe(missingBody);
  });

  test("provider generation failures surface the gateway reason end to end", async () => {
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      directAiGeneration: true,
      fetch: async () => Response.json({
        provider: "anthropic",
        baseUrl: "https://ai.example:91",
        apiKey: "gw-key",
        modelId: "GLM-5.3-Flash",
        system: "Suggest tags",
        prompt: "Body",
        maxOutputTokens: 32,
        currentTags: [],
        canonicalTags: {},
      }),
      providerFetch: async () => new Response(JSON.stringify({
        error: { message: "分组 svip 下模型 GLM-5.3-Flash 无可用渠道", type: "new_api_error" },
      }), { status: 503, headers: { "content-type": "application/json" } }),
    });
    await expect(client.suggestAiTags({ title: "Note", contentMarkdown: "Body", currentTags: [] }))
      .rejects.toThrow("HTTP 503: 分组 svip 下模型 GLM-5.3-Flash 无可用渠道");
  });
});

describe("direct plugin AI", () => {
  test("does not repeat native generation on the instance after a provider network failure", async () => {
    const paths = [];
    let providerRequests = 0;
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      directAiGeneration: true,
      fetch: async url => {
        paths.push(new URL(String(url)).pathname);
        return Response.json({ provider: "openai-compatible", baseUrl: "https://provider.example.com/v1", apiKey: "key", modelId: "model", system: "Translate", prompt: "hello", maxOutputTokens: 100 });
      },
      providerFetch: async () => { providerRequests++; throw new TypeError("NetworkError during provider request"); },
    });
    await expect(client.pluginAi.generate({ prompt: "hello", maxOutputTokens: 100 })).rejects.toThrow(/NetworkError/);
    expect(paths).toEqual(["/api/v1/plugins/ai/generate/prepare"]);
    expect(providerRequests).toBe(1);
  });

  test("prepares then calls the model provider", async () => {
    const urls = [];
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      directAiGeneration: true,
      fetch: async (url) => {
        urls.push(String(url));
        if (String(url).endsWith("/generate/prepare")) {
          return new Response(JSON.stringify({
            provider: "openai-compatible",
            baseUrl: "https://openrouter.ai/api/v1",
            apiKey: "or-key",
            modelId: "openai/gpt-4o-mini",
            system: "Translate",
            prompt: "hello",
            maxOutputTokens: 100,
          }), { headers: { "content-type": "application/json" } });
        }
        throw new Error(`unexpected ${url}`);
      },
      providerFetch: async () => new Response(JSON.stringify({
        choices: [{ message: { content: "bonjour" } }],
      }), { headers: { "content-type": "application/json" } }),
    });
    const result = await client.pluginAi.generate({ system: "Translate", prompt: "hello", maxOutputTokens: 100 });
    expect(urls[0]).toBe("https://notes.example/api/v1/plugins/ai/generate/prepare");
    expect(result.text).toBe("bonjour");
  });
});
