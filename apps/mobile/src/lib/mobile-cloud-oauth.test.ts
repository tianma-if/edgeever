import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import {
  buildMobileCloudOAuthUrl,
  buildMobileOAuthAppLinkRedirectUri,
  generateSecureRandomBytes,
  isMobileOAuthCallbackUrl,
  MOBILE_OAUTH_REDIRECT_URI,
  parseMobileOAuthCallbackUrl,
  resolveMobileOAuthRedirectUri,
  runAndroidBrowserAuthSession,
  runMobileCloudOAuth,
  sha256Base64Url,
} from "./mobile-cloud-oauth";

describe("mobile cloud PKCE OAuth helper", () => {
  test("pure-JS sha256Base64Url matches Node crypto SHA-256 RFC 7636 vector", () => {
    const vector = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const expected = createHash("sha256").update(vector).digest("base64url");
    expect(sha256Base64Url(vector)).toBe(expected);
    expect(sha256Base64Url("")).toBe(createHash("sha256").update("").digest("base64url"));
  });

  test("builds strict mobile native start URL and validates callback state", () => {
    const url = new URL(
      buildMobileCloudOAuthUrl({
        provider: "apple",
        codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        state: "state_mobile_1234",
        locale: "zh-CN",
      }),
    );
    expect(url.origin).toBe("https://app.edgeever.app");
    expect(url.pathname).toBe("/_cloud/auth/native/start");
    expect(url.searchParams.get("client")).toBe("mobile");
    expect(url.searchParams.get("provider")).toBe("apple");
    expect(url.searchParams.get("redirect_uri")).toBe(MOBILE_OAUTH_REDIRECT_URI);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");

    expect(
      parseMobileOAuthCallbackUrl("edgeever://auth/callback?code=abc123&state=state_mobile_1234", "state_mobile_1234"),
    ).toEqual({ ok: true, code: "abc123" });
    expect(
      parseMobileOAuthCallbackUrl("edgeever://auth/callback?code=abc123&state=wrong", "state_mobile_1234"),
    ).toEqual({ ok: false, code: "oauth_state_mismatch" });
    expect(
      parseMobileOAuthCallbackUrl("edgeever://auth/callback?error=access_denied&state=state_mobile_1234", "state_mobile_1234"),
    ).toEqual({ ok: false, code: "oauth_cancelled" });

    // Android HTTPS App Link callback support & host/path validation
    expect(resolveMobileOAuthRedirectUri("android")).toBe(
      "https://app.edgeever.app/_cloud/auth/native/app-callback",
    );
    expect(resolveMobileOAuthRedirectUri("ios")).toBe("edgeever://auth/callback");
    expect(
      parseMobileOAuthCallbackUrl(
        "https://app.edgeever.app/_cloud/auth/native/app-callback?code=applink123&state=state_mobile_1234",
        "state_mobile_1234",
      ),
    ).toEqual({ ok: true, code: "applink123" });
    expect(
      isMobileOAuthCallbackUrl("https://evil.example/_cloud/auth/native/app-callback?code=abc&state=12345678"),
    ).toBe(false);
    expect(
      isMobileOAuthCallbackUrl("https://app.edgeever.app/other?code=abc&state=12345678"),
    ).toBe(false);
  });

  test("Android HTTPS App Link OAuth exchanges with matching HTTPS redirectUri for both App Link and fallback deep link", async () => {
    const appLinkUri = buildMobileOAuthAppLinkRedirectUri();

    for (const callbackPrefix of [appLinkUri, MOBILE_OAUTH_REDIRECT_URI]) {
      let exchangedBody: Record<string, string> | null = null;
      let exchangedHeaders: Record<string, string> | null = null;
      const res = await runMobileCloudOAuth({
        provider: "google",
        locale: "zh-CN",
        redirectUri: appLinkUri,
        deviceId: "mobile-android-device-001",
        platformOs: "android",
        openAuthSessionAsync: async (authUrl, redirectUri) => {
          expect(redirectUri).toBe(appLinkUri);
          const parsed = new URL(authUrl);
          expect(parsed.searchParams.get("redirect_uri")).toBe(appLinkUri);
          const state = parsed.searchParams.get("state")!;
          return {
            type: "success",
            url: `${callbackPrefix}?code=android_code_123&state=${encodeURIComponent(state)}`,
          };
        },
        fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          exchangedHeaders = (init?.headers ?? null) as Record<string, string> | null;
          exchangedBody = JSON.parse(String(init?.body)) as Record<string, string>;
          return new Response(
            JSON.stringify({
              ok: true,
              instanceUrl: "https://app.edgeever.app",
              sessionToken: "eec1.ten_and.tok_456",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }) as typeof fetch,
      });

      expect(res).toEqual({
        ok: true,
        instanceUrl: "https://app.edgeever.app",
        sessionToken: "eec1.ten_and.tok_456",
      });
      expect(exchangedBody!.redirectUri).toBe(appLinkUri);
      expect(exchangedBody!.deviceId).toBe("mobile-android-device-001");
      expect(exchangedHeaders!["User-Agent"]).toBe("EdgeEver Mobile (Android)");
    }
  });

  test("runAndroidBrowserAuthSession waits across AppState resume race and accepts fallback scheme", async () => {
    let urlHandler: ((event: { url: string }) => void) | null = null;
    let appStateHandler: ((state: string) => void) | null = null;

    const sessionPromise = runAndroidBrowserAuthSession({
      authUrl: "https://app.edgeever.app/_cloud/auth/native/start",
      dismissGraceMs: 80,
      openBrowserAsync: async () => ({ type: "opened" }),
      addUrlListener: (handler) => {
        urlHandler = handler;
        return { remove: () => { urlHandler = null; } };
      },
      addAppStateListener: (handler) => {
        appStateHandler = handler;
        return { remove: () => { appStateHandler = null; } };
      },
    });

    await Promise.resolve();
    // Simulate AppState returning to active slightly before Linking delivers the fallback URL
    appStateHandler?.("active");
    setTimeout(() => {
      urlHandler?.({ url: "edgeever://auth/callback?code=late_code&state=state_12345678" });
    }, 15);

    expect(await sessionPromise).toEqual({
      type: "success",
      url: "edgeever://auth/callback?code=late_code&state=state_12345678",
    });

    // When user closes Custom Tab without callback, resolves dismiss after grace window
    const dismissPromise = runAndroidBrowserAuthSession({
      authUrl: "https://app.edgeever.app/_cloud/auth/native/start",
      dismissGraceMs: 25,
      openBrowserAsync: async () => ({ type: "opened" }),
      addUrlListener: () => ({ remove: () => {} }),
      addAppStateListener: (handler) => {
        appStateHandler = handler;
        return { remove: () => {} };
      },
    });
    await Promise.resolve();
    appStateHandler?.("active");
    expect(await dismissPromise).toEqual({ type: "dismiss" });
  });

  test("runs end-to-end openAuthSessionAsync + PKCE exchange and handles cancel", async () => {
    const cancelRes = await runMobileCloudOAuth({
      provider: "google",
      openAuthSessionAsync: async () => ({ type: "cancel" }),
    });
    expect(cancelRes).toEqual({ ok: false, code: "oauth_cancelled" });

    let capturedChallenge = "";
    let exchangedBody: Record<string, string> | null = null;
    const events: string[] = [];
    const okRes = await runMobileCloudOAuth({
      provider: "github",
      locale: "en-US",
      openAuthSessionAsync: async (authUrl, redirectUri) => {
        expect(redirectUri).toBe("edgeever://auth/callback");
        const parsed = new URL(authUrl);
        capturedChallenge = parsed.searchParams.get("code_challenge")!;
        const state = parsed.searchParams.get("state")!;
        events.push("browser");
        return {
          type: "success",
          url: `edgeever://auth/callback?code=mob_code_xyz&state=${encodeURIComponent(state)}`,
        };
      },
      onCallbackReceived: () => {
        events.push("callback");
      },
      fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        events.push("exchange");
        exchangedBody = JSON.parse(String(init?.body)) as Record<string, string>;
        return new Response(
          JSON.stringify({
            ok: true,
            instanceUrl: "https://app.edgeever.app",
            sessionToken: "eec1.ten_mob.tok_123",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch,
    });

    expect(events).toEqual(["browser", "callback", "exchange"]);

    expect(okRes).toEqual({
      ok: true,
      instanceUrl: "https://app.edgeever.app",
      sessionToken: "eec1.ten_mob.tok_123",
    });
    expect(exchangedBody!.code).toBe("mob_code_xyz");
    expect(sha256Base64Url(exchangedBody!.codeVerifier!)).toBe(capturedChallenge);
  });

  test("uses expo-crypto fallback and fails closed instead of falling back to Math.random", () => {
    const fromExpo = generateSecureRandomBytes(8, {
      getRandomValues: undefined,
      getExpoRandomBytes: (len) => new Uint8Array(len).fill(7),
    });
    expect(fromExpo.length).toBe(8);

    const originalCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: undefined });
    try {
      expect(() =>
        generateSecureRandomBytes(16, {
          getExpoRandomBytes: undefined,
        }),
      ).toThrow("Secure random generator is unavailable");
    } finally {
      Object.defineProperty(globalThis, "crypto", { configurable: true, value: originalCrypto });
    }
  });
});
