export type MobileCloudOAuthProvider = "google" | "apple" | "github";

export const MOBILE_CLOUD_ORIGIN = "https://app.edgeever.app";
export const MOBILE_OAUTH_REDIRECT_URI = "edgeever://auth/callback";
export const MOBILE_OAUTH_APP_LINK_PATH = "/_cloud/auth/native/app-callback";

export const buildMobileOAuthAppLinkRedirectUri = (cloudOrigin = MOBILE_CLOUD_ORIGIN): string =>
  `${cloudOrigin.replace(/\/+$/, "")}${MOBILE_OAUTH_APP_LINK_PATH}`;

export const resolveMobileOAuthRedirectUri = (
  platformOs?: string,
  cloudOrigin = MOBILE_CLOUD_ORIGIN,
): string =>
  platformOs === "android"
    ? buildMobileOAuthAppLinkRedirectUri(cloudOrigin)
    : MOBILE_OAUTH_REDIRECT_URI;

export const isMobileOAuthCallbackUrl = (
  rawUrl: string,
  cloudOrigin = MOBILE_CLOUD_ORIGIN,
): boolean => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol === "edgeever:" && parsed.hostname === "auth" && parsed.pathname === "/callback") {
    return true;
  }
  let expectedHost: string;
  try {
    expectedHost = new URL(cloudOrigin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    !parsed.port &&
    parsed.hostname.toLowerCase() === expectedHost &&
    parsed.pathname === MOBILE_OAUTH_APP_LINK_PATH
  );
};

const BASE64URL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const bytesToBase64Url = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += BASE64URL_CHARS[b0 >> 2];
    out += BASE64URL_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += BASE64URL_CHARS[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += BASE64URL_CHARS[b2 & 63];
  }
  return out;
};

const loadExpoRandomBytes = (): ((length: number) => Uint8Array) | null => {
  try {
    // Dynamic require keeps Bun unit tests decoupled from React Native native modules
    // while giving Hermes/Android a guaranteed CSPRNG via expo-crypto.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-crypto") as { getRandomBytes?: (byteCount: number) => Uint8Array };
    return typeof mod?.getRandomBytes === "function" ? mod.getRandomBytes : null;
  } catch {
    return null;
  }
};

export const generateSecureRandomBytes = (
  length: number,
  options?: {
    getRandomValues?: (target: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
    getExpoRandomBytes?: (byteCount: number) => Uint8Array;
  },
): Uint8Array => {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  const webGetRandomValues = options?.getRandomValues
    ?? (typeof globalThis.crypto?.getRandomValues === "function"
      ? (target: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(target)
      : null);
  if (webGetRandomValues) {
    webGetRandomValues(bytes);
    return bytes;
  }
  const expoRandom = options?.getExpoRandomBytes ?? loadExpoRandomBytes();
  if (expoRandom) {
    return expoRandom(length);
  }
  throw new Error("Secure random generator is unavailable");
};

// Pure-JS FIPS 180-4 SHA-256 (Hermes / React Native compatible without extra native modules).
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const utf8Bytes = (input: string): Uint8Array => {
  const out: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(++i);
      code = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00));
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(out);
};

export const sha256Base64Url = (input: string): string => {
  const msg = utf8Bytes(input);
  const bitLen = msg.length * 8;
  const paddedLen = Math.ceil((msg.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15]! >>> 7) | (w[i - 15]! << 25)) ^ ((w[i - 15]! >>> 18) | (w[i - 15]! << 14)) ^ (w[i - 15]! >>> 3);
      const s1 = ((w[i - 2]! >>> 17) | (w[i - 2]! << 15)) ^ ((w[i - 2]! >>> 19) | (w[i - 2]! << 13)) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const outView = new DataView(digest.buffer);
  outView.setUint32(0, h0, false); outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false); outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false); outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false); outView.setUint32(28, h7, false);
  return bytesToBase64Url(digest);
};

export const createPkceMaterial = (
  randomProvider?: Parameters<typeof generateSecureRandomBytes>[1],
) => {
  const codeVerifier = bytesToBase64Url(generateSecureRandomBytes(32, randomProvider));
  const codeChallenge = sha256Base64Url(codeVerifier);
  const state = bytesToBase64Url(generateSecureRandomBytes(24, randomProvider));
  return { codeVerifier, codeChallenge, state };
};

export const buildMobileCloudOAuthUrl = (input: {
  provider: MobileCloudOAuthProvider;
  codeChallenge: string;
  state: string;
  locale?: string;
  cloudOrigin?: string;
  redirectUri?: string;
}): string => {
  const origin = (input.cloudOrigin ?? MOBILE_CLOUD_ORIGIN).replace(/\/+$/, "");
  const url = new URL("/_cloud/auth/native/start", origin);
  url.searchParams.set("client", "mobile");
  url.searchParams.set("provider", input.provider);
  url.searchParams.set("redirect_uri", input.redirectUri ?? MOBILE_OAUTH_REDIRECT_URI);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", input.state);
  if (input.locale?.trim()) url.searchParams.set("locale", input.locale.trim());
  return url.toString();
};

export const parseMobileOAuthCallbackUrl = (
  rawUrl: string,
  expectedState: string,
  options?: { cloudOrigin?: string },
): { ok: true; code: string } | { ok: false; code: string } => {
  if (!isMobileOAuthCallbackUrl(rawUrl, options?.cloudOrigin)) {
    return { ok: false, code: "oauth_failed" };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, code: "oauth_failed" };
  }
  const returnedState = parsed.searchParams.get("state") ?? "";
  if (!returnedState || returnedState !== expectedState) {
    return { ok: false, code: "oauth_state_mismatch" };
  }
  const error = (parsed.searchParams.get("error") ?? "").trim();
  if (error) {
    return { ok: false, code: error === "access_denied" ? "oauth_cancelled" : error };
  }
  const code = (parsed.searchParams.get("code") ?? "").trim();
  if (!code) {
    return { ok: false, code: "oauth_failed" };
  }
  return { ok: true, code };
};

export const buildMobileCloudUserAgent = (platformOs?: string): string => {
  if (platformOs === "android") return "EdgeEver Mobile (Android)";
  if (platformOs === "ios") return "EdgeEver Mobile (iPhone; iOS)";
  return "EdgeEver Mobile";
};

export const exchangeMobileCloudOAuthCode = async (input: {
  code: string;
  codeVerifier: string;
  redirectUri?: string;
  deviceId?: string;
  platformOs?: string;
  fetchImpl?: typeof fetch;
  cloudOrigin?: string;
}): Promise<
  | { ok: true; instanceUrl: string; sessionToken: string }
  | { ok: false; code: string }
> => {
  const origin = (input.cloudOrigin ?? MOBILE_CLOUD_ORIGIN).replace(/\/+$/, "");
  const fetchFn = input.fetchImpl ?? fetch;
  const deviceId = input.deviceId?.trim();
  try {
    const response = await fetchFn(`${origin}/_cloud/auth/native/exchange`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": buildMobileCloudUserAgent(input.platformOs),
      },
      body: JSON.stringify({
        code: input.code,
        codeVerifier: input.codeVerifier,
        redirectUri: input.redirectUri ?? MOBILE_OAUTH_REDIRECT_URI,
        ...(deviceId ? { deviceId } : {}),
      }),
    });
    const payload = await response.json().catch(() => null) as {
      ok?: unknown;
      instanceUrl?: unknown;
      sessionToken?: unknown;
      error?: unknown;
    } | null;
    if (
      !response.ok ||
      !payload ||
      payload.ok !== true ||
      typeof payload.instanceUrl !== "string" ||
      !payload.instanceUrl.trim() ||
      typeof payload.sessionToken !== "string" ||
      !payload.sessionToken.trim()
    ) {
      return {
        ok: false,
        code: typeof payload?.error === "string" ? payload.error : "oauth_exchange_failed",
      };
    }
    return {
      ok: true,
      instanceUrl: payload.instanceUrl.trim().replace(/\/+$/, ""),
      sessionToken: payload.sessionToken.trim(),
    };
  } catch {
    return { ok: false, code: "oauth_exchange_failed" };
  }
};

export const runAndroidBrowserAuthSession = async (input: {
  authUrl: string;
  cloudOrigin?: string;
  dismissGraceMs?: number;
  openBrowserAsync: (url: string) => Promise<{ type: string }>;
  addUrlListener: (handler: (event: { url: string }) => void) => { remove: () => void };
  addAppStateListener: (handler: (state: string) => void) => { remove: () => void };
}): Promise<{ type: string; url?: string }> => {
  const graceMs = input.dismissGraceMs ?? 450;
  let settled = false;
  let browserOpened = false;
  let dismissTimer: ReturnType<typeof setTimeout> | null = null;
  let urlSubscription: { remove: () => void } | null = null;
  let appStateSubscription: { remove: () => void } | null = null;

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      if (dismissTimer) {
        clearTimeout(dismissTimer);
        dismissTimer = null;
      }
      urlSubscription?.remove();
      urlSubscription = null;
      appStateSubscription?.remove();
      appStateSubscription = null;
    };

    const finish = (result: { type: string; url?: string }) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    urlSubscription = input.addUrlListener((event) => {
      if (event?.url && isMobileOAuthCallbackUrl(event.url, input.cloudOrigin)) {
        finish({ type: "success", url: event.url });
      }
    });

    appStateSubscription = input.addAppStateListener((nextState) => {
      if (nextState !== "active" || !browserOpened || settled) return;
      if (dismissTimer) clearTimeout(dismissTimer);
      dismissTimer = setTimeout(() => {
        finish({ type: "dismiss" });
      }, graceMs);
    });

    void input
      .openBrowserAsync(input.authUrl)
      .then((openResult) => {
        if (settled) return;
        if (openResult.type === "opened") {
          browserOpened = true;
          return;
        }
        finish({ type: openResult.type || "cancel" });
      })
      .catch((error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      });
  });
};

export const runMobileCloudOAuth = async (input: {
  provider: MobileCloudOAuthProvider;
  locale?: string;
  redirectUri?: string;
  deviceId?: string;
  platformOs?: string;
  openAuthSessionAsync: (url: string, redirectUrl: string) => Promise<{ type: string; url?: string }>;
  onCallbackReceived?: () => void;
  fetchImpl?: typeof fetch;
  cloudOrigin?: string;
}): Promise<
  | { ok: true; instanceUrl: string; sessionToken: string }
  | { ok: false; code: string }
> => {
  const redirectUri = input.redirectUri ?? MOBILE_OAUTH_REDIRECT_URI;
  const { codeVerifier, codeChallenge, state } = createPkceMaterial();
  const authUrl = buildMobileCloudOAuthUrl({
    provider: input.provider,
    codeChallenge,
    state,
    locale: input.locale,
    cloudOrigin: input.cloudOrigin,
    redirectUri,
  });

  const browserResult = await input.openAuthSessionAsync(authUrl, redirectUri);
  if (browserResult.type === "cancel" || browserResult.type === "dismiss") {
    return { ok: false, code: "oauth_cancelled" };
  }
  if (browserResult.type !== "success" || !browserResult.url) {
    return { ok: false, code: "oauth_failed" };
  }

  const parsed = parseMobileOAuthCallbackUrl(browserResult.url, state, {
    cloudOrigin: input.cloudOrigin,
  });
  if (!parsed.ok) return parsed;

  input.onCallbackReceived?.();

  return exchangeMobileCloudOAuthCode({
    code: parsed.code,
    codeVerifier,
    redirectUri,
    deviceId: input.deviceId,
    platformOs: input.platformOs,
    fetchImpl: input.fetchImpl,
    cloudOrigin: input.cloudOrigin,
  });
};
