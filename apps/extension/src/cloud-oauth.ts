export type ExtensionCloudOAuthProvider = "google" | "apple" | "github";

export const EXTENSION_CLOUD_ORIGIN = "https://app.edgeever.app";
const PENDING_OAUTH_STORAGE_KEY = "edgeever_ext_pending_oauth";
const EXTENSION_DEVICE_ID_STORAGE_KEY = "edgeever_ext_device_id";
const PENDING_OAUTH_TTL_MS = 10 * 60 * 1000;
const DEVICE_ID_RE = /^[a-zA-Z0-9._:-]{16,160}$/;

interface PendingExtensionOAuth {
  codeVerifier: string;
  state: string;
  redirectUri: string;
  createdAt: number;
}

interface StorageAreaLike {
  get(keys: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string): Promise<void>;
}

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const randomBase64Url = (byteLength: number): string => {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
};

export const sha256Base64Url = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return toBase64Url(new Uint8Array(digest));
};

const getOrCreateExtensionDeviceId = async (storage: StorageAreaLike): Promise<string> => {
  const stored = await storage.get(EXTENSION_DEVICE_ID_STORAGE_KEY).catch(() => ({} as Record<string, unknown>));
  const existing = stored[EXTENSION_DEVICE_ID_STORAGE_KEY];
  if (typeof existing === "string" && DEVICE_ID_RE.test(existing.trim())) {
    return existing.trim();
  }
  const next = `ext_${randomBase64Url(18)}`;
  await storage.set({ [EXTENSION_DEVICE_ID_STORAGE_KEY]: next }).catch(() => undefined);
  return next;
};

export const beginExtensionCloudOAuth = async (input: {
  provider: ExtensionCloudOAuthProvider;
  redirectUri: string;
  locale?: string;
  storage?: StorageAreaLike;
  cloudOrigin?: string;
}): Promise<string> => {
  const storage = input.storage ?? (chrome.storage.local as unknown as StorageAreaLike);
  const origin = (input.cloudOrigin ?? EXTENSION_CLOUD_ORIGIN).replace(/\/+$/, "");
  const codeVerifier = randomBase64Url(32);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const state = randomBase64Url(24);

  const pending: PendingExtensionOAuth = {
    codeVerifier,
    state,
    redirectUri: input.redirectUri,
    createdAt: Date.now(),
  };
  await storage.set({ [PENDING_OAUTH_STORAGE_KEY]: pending });

  const url = new URL("/_cloud/auth/native/start", origin);
  url.searchParams.set("client", "extension");
  url.searchParams.set("provider", input.provider);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  if (input.locale?.trim()) url.searchParams.set("locale", input.locale.trim());
  return url.toString();
};

export const completeExtensionCloudOAuthCallback = async (input: {
  search: string;
  storage?: StorageAreaLike;
  fetchImpl?: typeof fetch;
  cloudOrigin?: string;
}): Promise<
  | null
  | { ok: true; instanceUrl: string; sessionToken: string }
  | { ok: false; code: string }
> => {
  const params = new URLSearchParams(input.search);
  const code = (params.get("code") ?? "").trim();
  const error = (params.get("error") ?? "").trim();
  const state = (params.get("state") ?? "").trim();
  if (!code && !error) return null;

  const storage = input.storage ?? (chrome.storage.local as unknown as StorageAreaLike);
  const stored = await storage.get(PENDING_OAUTH_STORAGE_KEY);
  const pending = stored[PENDING_OAUTH_STORAGE_KEY] as PendingExtensionOAuth | undefined;
  await storage.remove(PENDING_OAUTH_STORAGE_KEY).catch(() => undefined);

  if (
    !pending ||
    typeof pending.state !== "string" ||
    !state ||
    pending.state !== state ||
    Date.now() - Number(pending.createdAt ?? 0) > PENDING_OAUTH_TTL_MS
  ) {
    return { ok: false, code: "oauth_state_mismatch" };
  }

  if (error || !code) {
    return { ok: false, code: error === "access_denied" ? "oauth_cancelled" : error || "oauth_failed" };
  }

  const origin = (input.cloudOrigin ?? EXTENSION_CLOUD_ORIGIN).replace(/\/+$/, "");
  const fetchFn = input.fetchImpl ?? fetch;
  const deviceId = await getOrCreateExtensionDeviceId(storage);
  try {
    const response = await fetchFn(`${origin}/_cloud/auth/native/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        codeVerifier: pending.codeVerifier,
        redirectUri: pending.redirectUri,
        deviceId,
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
