import { describe, expect, test } from "bun:test";
import {
  beginExtensionCloudOAuth,
  completeExtensionCloudOAuthCallback,
  sha256Base64Url,
} from "./src/cloud-oauth.ts";

function createMemoryStorage() {
  const map = new Map();
  return {
    async get(key) {
      return map.has(key) ? { [key]: map.get(key) } : {};
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) map.set(k, v);
    },
    async remove(key) {
      map.delete(key);
    },
  };
}

describe("extension cloud PKCE OAuth helper", () => {
  test("creates S256 PKCE start URL, validates callback state, and exchanges token", async () => {
    const storage = createMemoryStorage();
    const redirectUri = "chrome-extension://abcdefghijklmnop/options.html";

    const authUrl = await beginExtensionCloudOAuth({
      provider: "google",
      redirectUri,
      locale: "zh-CN",
      storage,
    });
    const parsed = new URL(authUrl);
    expect(parsed.origin).toBe("https://app.edgeever.app");
    expect(parsed.pathname).toBe("/_cloud/auth/native/start");
    expect(parsed.searchParams.get("client")).toBe("extension");
    expect(parsed.searchParams.get("provider")).toBe("google");
    expect(parsed.searchParams.get("redirect_uri")).toBe(redirectUri);
    const state = parsed.searchParams.get("state");
    const challenge = parsed.searchParams.get("code_challenge");

    let bodySent = null;
    const result = await completeExtensionCloudOAuthCallback({
      search: `?code=ext_code_123456&state=${encodeURIComponent(state)}`,
      storage,
      fetchImpl: async (_url, init) => {
        bodySent = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            ok: true,
            instanceUrl: "https://app.edgeever.app",
            sessionToken: "eec1.ten_ext.tok_999",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    expect(result).toEqual({
      ok: true,
      instanceUrl: "https://app.edgeever.app",
      sessionToken: "eec1.ten_ext.tok_999",
    });
    expect(bodySent.code).toBe("ext_code_123456");
    expect(bodySent.redirectUri).toBe(redirectUri);
    expect(bodySent.deviceId).toMatch(/^ext_[A-Za-z0-9_-]{24}$/);
    expect(await sha256Base64Url(bodySent.codeVerifier)).toBe(challenge);

    // Subsequent sign-in reuses the exact same persisted extension deviceId
    const secondAuthUrl = await beginExtensionCloudOAuth({
      provider: "google",
      redirectUri,
      storage,
    });
    const secondState = new URL(secondAuthUrl).searchParams.get("state");
    let secondBodySent = null;
    await completeExtensionCloudOAuthCallback({
      search: `?code=ext_code_789012&state=${encodeURIComponent(secondState)}`,
      storage,
      fetchImpl: async (_url, init) => {
        secondBodySent = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            ok: true,
            instanceUrl: "https://app.edgeever.app",
            sessionToken: "eec1.ten_ext.tok_1000",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });
    expect(secondBodySent.deviceId).toBe(bodySent.deviceId);

    // Replaying after state was cleared fails
    const replay = await completeExtensionCloudOAuthCallback({
      search: `?code=ext_code_123456&state=${encodeURIComponent(state)}`,
      storage,
    });
    expect(replay).toEqual({ ok: false, code: "oauth_state_mismatch" });
  });

  test("returns null when no OAuth params are present and handles cancel cleanly", async () => {
    const storage = createMemoryStorage();
    expect(await completeExtensionCloudOAuthCallback({ search: "", storage })).toBeNull();

    const authUrl = await beginExtensionCloudOAuth({
      provider: "github",
      redirectUri: "chrome-extension://abcdefghijklmnop/options.html",
      storage,
    });
    const state = new URL(authUrl).searchParams.get("state");
    const cancelled = await completeExtensionCloudOAuthCallback({
      search: `?error=access_denied&state=${encodeURIComponent(state)}`,
      storage,
    });
    expect(cancelled).toEqual({ ok: false, code: "oauth_cancelled" });
  });
});
