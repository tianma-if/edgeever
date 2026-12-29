import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { buildDesktopCloudUserAgent, createDesktopCloudOAuthManager, getOrCreateDesktopDeviceId } from "./cloud-oauth.mjs";

describe("desktop cloud PKCE OAuth loopback manager", () => {
  test("opens browser with S256 PKCE params, exchanges callback code, and focuses main window", async () => {
    let openedUrl = "";
    let focusedCount = 0;
    let exchangePayload = null;
    let exchangeHeaders = null;

    const tempDir = await mkdtemp(join(tmpdir(), "edgeever-cloud-oauth-did-"));
    try {
      const persistedDeviceId = await getOrCreateDesktopDeviceId(tempDir);
      expect(await getOrCreateDesktopDeviceId(tempDir)).toBe(persistedDeviceId);
      expect(buildDesktopCloudUserAgent("darwin")).toBe("EdgeEver Desktop (Macintosh; Mac OS X)");
      expect(buildDesktopCloudUserAgent("win32")).toBe("EdgeEver Desktop (Windows NT)");
      expect(buildDesktopCloudUserAgent("linux")).toBe("EdgeEver Desktop (Linux)");

      const manager = createDesktopCloudOAuthManager({
        cloudOrigin: "https://app.edgeever.app",
        platform: "darwin",
        openExternal: async (url) => {
          openedUrl = url;
        },
        focusMainWindow: () => {
          focusedCount += 1;
        },
        getDeviceId: () => getOrCreateDesktopDeviceId(tempDir),
        fetchImpl: async (url, init) => {
          expect(url).toBe("https://app.edgeever.app/_cloud/auth/native/exchange");
          exchangeHeaders = init.headers;
          exchangePayload = JSON.parse(String(init.body));
          return new Response(
            JSON.stringify({
              ok: true,
              instanceUrl: "https://app.edgeever.app",
              sessionToken: "eec1.ten_123.sess_abc",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        },
      });

      const authPromise = manager.start({ provider: "google", locale: "zh-CN" });

      // Wait briefly until openExternal has been invoked
      for (let i = 0; i < 40 && !openedUrl; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
      }

      const parsed = new URL(openedUrl);
      expect(parsed.origin).toBe("https://app.edgeever.app");
      expect(parsed.pathname).toBe("/_cloud/auth/native/start");
      expect(parsed.searchParams.get("client")).toBe("desktop");
      expect(parsed.searchParams.get("provider")).toBe("google");
      expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
      const redirectUri = parsed.searchParams.get("redirect_uri");
      const state = parsed.searchParams.get("state");
      const challenge = parsed.searchParams.get("code_challenge");
      expect(redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);

      // Mismatched state returns 400 and does NOT abort the active flow
      const badStateRes = await fetch(`${redirectUri}?code=fake&state=wrong-state`);
      expect(badStateRes.status).toBe(400);

      // Legitimate callback completes the exchange
      const cbRes = await fetch(`${redirectUri}?code=one_time_auth_code_123456&state=${encodeURIComponent(state)}`);
      expect(cbRes.status).toBe(200);
      expect(await cbRes.text()).toContain("登录成功");

      const result = await authPromise;
      expect(result).toEqual({
        ok: true,
        instanceUrl: "https://app.edgeever.app",
        sessionToken: "eec1.ten_123.sess_abc",
      });
      expect(focusedCount).toBe(1);
      expect(exchangePayload.code).toBe("one_time_auth_code_123456");
      expect(exchangePayload.redirectUri).toBe(redirectUri);
      expect(exchangePayload.deviceId).toBe(persistedDeviceId);
      expect(exchangeHeaders["User-Agent"]).toBe("EdgeEver Desktop (Macintosh; Mac OS X)");
      const recomputedChallenge = createHash("sha256").update(exchangePayload.codeVerifier).digest("base64url");
      expect(recomputedChallenge).toBe(challenge);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("handles user cancellation via cancel() and browser error=access_denied cleanly", async () => {
    const opened = [];
    const manager = createDesktopCloudOAuthManager({
      openExternal: async (url) => {
        opened.push(url);
      },
    });

    const p1 = manager.start({ provider: "apple", locale: "en-US" });
    for (let i = 0; i < 40 && opened.length < 1; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(await manager.reopen()).toEqual({ ok: true });
    expect(opened).toHaveLength(2);
    manager.cancel();
    expect(await p1).toEqual({ ok: false, code: "oauth_cancelled" });

    // Browser cancellation callback
    const p2 = manager.start({ provider: "github", locale: "en-US" });
    for (let i = 0; i < 40 && opened.length < 3; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const parsed = new URL(opened[2]);
    const cbRes = await fetch(
      `${parsed.searchParams.get("redirect_uri")}?error=access_denied&state=${encodeURIComponent(parsed.searchParams.get("state"))}`,
    );
    expect(cbRes.status).toBe(200);
    expect(await p2).toEqual({ ok: false, code: "oauth_cancelled" });
  });
});
