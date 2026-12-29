import { describe, expect, test } from "bun:test";
import { ApiRequestError, createMobileEdgeEverClient, getMfaChallenge } from "./mobile-client.ts";

const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("createMobileEdgeEverClient", () => {
  for (const [provider, expectedPath, responseBody] of [
    ["openai-compatible", "/chat/completions", { choices: [{ message: { content: '["work", "notes"]' } }] }],
    ["anthropic", "/messages", { content: [{ type: "text", text: '["work", "notes"]' }] }],
    ["google", "/models/gemini-2.5-flash:generateContent", { candidates: [{ content: { parts: [{ text: '["work", "notes"]' }] } }] }],
  ]) {
    test(`suggestAiTags completes directly via fetch for ${provider}`, async () => {
      const seenUrls = [];
      const client = createMobileEdgeEverClient({
        baseUrl: "https://edgeever.example",
        token: "session-token",
        fetch: async (url) => {
          const href = String(url);
          seenUrls.push(href);
          if (href.endsWith("/api/v1/ai/tag-suggestions/prepare")) {
            return jsonResponse({
              provider,
              baseUrl: "https://provider.example/v1",
              apiKey: "secret-key",
              modelId: "gemini-2.5-flash",
              system: "Suggest tags",
              prompt: "Hello world",
              maxOutputTokens: 128,
              currentTags: ["existing"],
              canonicalTags: { work: "Work" },
            });
          }
          expect(href).toBe(`https://provider.example/v1${expectedPath}`);
          return jsonResponse(responseBody);
        },
      });

      const result = await client.suggestAiTags({ title: "Hello", contentMarkdown: "Body", currentTags: ["existing"] });
      expect(result.suggestions).toEqual([
        { existing: true, name: "Work" },
        { existing: false, name: "notes" },
      ]);
      expect(seenUrls).toHaveLength(2);
    });
  }

  test("extracts MFA challenge from ApiRequestError", () => {
    const error = new ApiRequestError("MFA required", 401, "mfa_required", {
      challengeToken: "tok-123",
      expiresAt: "2026-12-01T00:00:00Z",
      methods: ["totp"],
    });
    expect(getMfaChallenge(error)).toEqual({
      challengeToken: "tok-123",
      expiresAt: "2026-12-01T00:00:00Z",
      methods: ["totp"],
    });
  });

  test("fetches resource metadata with bearer auth", async () => {
    const seen = [];
    const client = createMobileEdgeEverClient({
      baseUrl: "https://edgeever.example",
      token: "session-token",
      fetch: async (url, init) => {
        seen.push({ url: String(url), auth: new Headers(init?.headers).get("Authorization") });
        return jsonResponse({ byteSize: 4200, updatedAt: "2026-12-03T10:00:00Z" });
      },
    });
    expect(await client.getResourceMetadata("res_abc")).toEqual({
      byteSize: 4200,
      updatedAt: "2026-12-03T10:00:00Z",
    });
    expect(seen).toEqual([
      { url: "https://edgeever.example/api/v1/resources/res_abc/metadata", auth: "Bearer session-token" },
    ]);
  });

  test("posts mergeMemos payload to /api/v1/memos/merge", async () => {
    const calls = [];
    const client = createMobileEdgeEverClient({
      baseUrl: "https://edgeever.example",
      token: "session-token",
      fetch: async (url, init) => {
        calls.push({ url: String(url), method: init?.method, body: init?.body });
        return jsonResponse({ memo: { id: "memo-merged" } }, 201);
      },
    });

    const result = await client.mergeMemos({ memoIds: ["m1", "m2"], notebookId: "nb-1" });
    expect(result.memo.id).toBe("memo-merged");
    expect(calls).toEqual([
      {
        url: "https://edgeever.example/api/v1/memos/merge",
        method: "POST",
        body: JSON.stringify({ memoIds: ["m1", "m2"], notebookId: "nb-1" }),
      },
    ]);
  });
});
