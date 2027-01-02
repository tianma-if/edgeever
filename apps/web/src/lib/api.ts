import {
  ApiRequestError,
  createEdgeEverClient,
  MAX_SINGLE_REQUEST_UPLOAD_BYTES,
  type EdgeEverClientRequestContext,
  type ResourceUploadProgressOptions,
} from "@edgeever/client";
export { MAX_SINGLE_REQUEST_UPLOAD_BYTES };
export type { ResourceUploadProgressOptions };
import type { AuthSession } from "@edgeever/shared";
import { normalizeInstanceUrl } from "@edgeever/shared/public-demo";
import {
  POSTER_RENDER_EVENTS_PATH,
  POSTER_RENDER_EVENTS_PROTOCOL,
  POSTER_RENDER_SESSION_PROTOCOL_PREFIX,
} from "@edgeever/shared/poster-render-events";
import { createClientUuid } from "./client-id";
import {
  clearPendingCloudBillingReturn,
  observeCloudEntitlementResponse,
  resetCloudEntitlementTracker,
} from "./cloud-entitlement-sync";

export { ApiRequestError };
export type {
  AiProviderCreatePayload,
  AiProviderUpdatePayload,
  InstanceHealth,
  InstanceRelease,
  JsonBackupPage,
  MarkdownExportPage,
  MemoShareResponse,
  SyncBootstrapResponse,
  SyncChangesResponse,
} from "@edgeever/client";

const WEB_DEVICE_ID_STORAGE_KEY = "edgeever.web.device-id";
export const DESKTOP_API_BASE_URL_STORAGE_KEY = "edgeever.desktop.api-base-url";
const DESKTOP_SESSION_STORAGE_KEY = "edgeever.desktop.session";
let desktopSessionToken: string | null | undefined;

export const getCachedDesktopSession = (): AuthSession | null => {
  if (typeof window === "undefined" || !window.edgeeverDesktop?.isAvailable) return null;
  try {
    const value = window.localStorage.getItem(DESKTOP_SESSION_STORAGE_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as AuthSession;
    return parsed && typeof parsed === "object" && "authenticated" in parsed ? parsed : null;
  } catch {
    return null;
  }
};

export const getDesktopSessionToken = () => {
  if (typeof window === "undefined" || !window.edgeeverDesktop?.isAvailable) return undefined;
  if (desktopSessionToken) return desktopSessionToken;

  const storedToken = window.edgeeverDesktop.getSessionToken().trim();
  const legacyToken = getCachedDesktopSession()?.sessionToken?.trim() ?? "";
  // A legacy token remains only when secure persistence has not completed,
  // so it must win over a possibly stale encrypted file from an earlier login.
  desktopSessionToken = legacyToken || storedToken || null;
  return desktopSessionToken ?? undefined;
};

const setDesktopSessionToken = async (value: string) => {
  desktopSessionToken = value;
  try {
    await window.edgeeverDesktop?.setSessionToken(value);
    return true;
  } catch {
    return false;
  }
};

const clearDesktopSessionToken = () => {
  desktopSessionToken = null;
  void window.edgeeverDesktop?.clearSessionToken().catch(() => {});
};

export const cacheDesktopSession = async (session: AuthSession) => {
  if (typeof window === "undefined" || !window.edgeeverDesktop?.isAvailable) return;
  try {
    const cached = getCachedDesktopSession();
    const candidateToken = session.authenticated
      ? session.sessionToken ?? cached?.sessionToken
      : undefined;
    let tokenStoredSecurely = true;
    if (candidateToken) {
      tokenStoredSecurely = await setDesktopSessionToken(candidateToken);
    } else if (
      session.authenticated &&
      cached?.authenticated &&
      cached.user?.id !== session.user?.id
    ) {
      clearDesktopSessionToken();
    }
    const { sessionToken: _sessionToken, ...cachedSession } = session;
    window.localStorage.setItem(
      DESKTOP_SESSION_STORAGE_KEY,
      JSON.stringify(candidateToken && !tokenStoredSecurely ? { ...cachedSession, sessionToken: candidateToken } : cachedSession),
    );
  } catch {
    // A session cache is an offline convenience and must never block login.
  }
};

export const clearCachedDesktopSession = () => {
  resetCloudEntitlementTracker();
  clearPendingCloudBillingReturn();
  if (typeof window === "undefined" || !window.edgeeverDesktop?.isAvailable) return;
  try {
    window.localStorage.removeItem(DESKTOP_SESSION_STORAGE_KEY);
  } catch {
    // Ignore restricted storage contexts.
  }
  clearDesktopSessionToken();
};

export const getConfiguredDesktopApiBaseUrl = () => {
  if (typeof window === "undefined" || !window.edgeeverDesktop?.isAvailable) return "";

  try {
    const savedUrl = (window.localStorage.getItem(DESKTOP_API_BASE_URL_STORAGE_KEY) ?? "").trim();
    if (savedUrl) return savedUrl.replace(/\/$/, "");
  } catch {}

  const bridgeUrl = (window.edgeeverDesktop.apiBaseUrl ?? "").trim();
  return bridgeUrl.replace(/\/$/, "");
};

export class DesktopInstanceUrlError extends Error {
  constructor() {
    super("Desktop instance URL must use http or https");
    this.name = "DesktopInstanceUrlError";
  }
}

export const saveDesktopApiBaseUrl = async (value: string) => {
  const normalized = normalizeInstanceUrl(value);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new DesktopInstanceUrlError();
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new DesktopInstanceUrlError();
  }

  if (getConfiguredDesktopApiBaseUrl() !== normalized) {
    clearCachedDesktopSession();
  }
  await window.edgeeverDesktop?.setApiBaseUrl(normalized);
  window.localStorage.setItem(DESKTOP_API_BASE_URL_STORAGE_KEY, normalized);
  return normalized;
};

export const acceptDesktopOAuthSession = async (input: {
  instanceUrl: string;
  sessionToken: string;
}): Promise<AuthSession> => {
  const normalizedUrl = await saveDesktopApiBaseUrl(input.instanceUrl);
  const token = input.sessionToken.trim();
  if (!token) {
    throw new ApiRequestError("Authentication failed", 401, "oauth_exchange_failed");
  }
  await setDesktopSessionToken(token);
  desktopSessionRejected = false;
  const session = await api.getSession();
  if (!session.authenticated) {
    clearCachedDesktopSession();
    throw new ApiRequestError("Authentication failed", 401, "unauthorized");
  }
  const merged: AuthSession = { ...session, sessionToken: token };
  await cacheDesktopSession(merged);
  window.localStorage.setItem(DESKTOP_API_BASE_URL_STORAGE_KEY, normalizedUrl);
  return merged;
};

const createWebDeviceId = () => `web-${createClientUuid()}`;

export const getOrCreateClientDeviceId = () => {
  try {
    const existing = window.localStorage.getItem(WEB_DEVICE_ID_STORAGE_KEY);
    if (existing) return existing;

    const deviceId = createWebDeviceId();
    window.localStorage.setItem(WEB_DEVICE_ID_STORAGE_KEY, deviceId);
    return deviceId;
  } catch {
    return createWebDeviceId();
  }
};

let desktopSessionRejected = false;
let unauthorizedConfirmPromise: Promise<boolean> | null = null;
let unauthorizedConfirmContext: string | null = null;

const isLoginRequest = (path: string) =>
  path === "/api/v1/auth/login" || path === "/api/v1/auth/login/mfa";

const isDesktopPublicRequest = (path: string) =>
  path === "/api/release" || isLoginRequest(path) || path === "/api/v1/auth/session";

const isAuthSession = (value: unknown): value is AuthSession => {
  if (!value || typeof value !== "object") return false;
  const session = value as AuthSession;
  return typeof session.authRequired === "boolean"
    && typeof session.authenticated === "boolean"
    && typeof session.demoMode === "boolean"
    && (session.authenticated
      ? Boolean(session.user && typeof session.user.id === "string" && session.user.id.trim())
      : session.authRequired && session.user === null);
};

/** Only an explicit authentication rejection confirms that a session is lost. */
const confirmSessionLost = async (): Promise<boolean> => {
  if (typeof window === "undefined") return true;
  const context = JSON.stringify([getConfiguredDesktopApiBaseUrl(), getDesktopSessionToken()]);
  if (unauthorizedConfirmPromise && unauthorizedConfirmContext === context) return unauthorizedConfirmPromise;

  const promise = (async () => {
    try {
      const headers = new Headers();
      const isDesktop = Boolean(window.edgeeverDesktop?.isAvailable);
      const sessionToken = isDesktop ? getDesktopSessionToken() : undefined;
      if (sessionToken) headers.set("Authorization", `Bearer ${sessionToken}`);
      const baseUrl = getConfiguredDesktopApiBaseUrl();
      const response = await fetch(`${baseUrl}/api/v1/auth/session`, {
        credentials: "include",
        headers,
      });
      if (!response.ok) return response.status === 401;
      const session: unknown = await response.json().catch(() => null);
      return isAuthSession(session) && session.authenticated === false;
    } catch {
      return false;
    } finally {
      queueMicrotask(() => {
        if (unauthorizedConfirmPromise === promise) {
          unauthorizedConfirmPromise = null;
          unauthorizedConfirmContext = null;
        }
      });
    }
  })();

  unauthorizedConfirmPromise = promise;
  unauthorizedConfirmContext = context;
  return promise;
};

const notifyUnauthorized = async (isDesktop: boolean, rejectedDesktopSessionToken?: string) => {
  const baseUrl = getConfiguredDesktopApiBaseUrl();
  if (isDesktop && desktopSessionRejected) return;

  if (isDesktop && rejectedDesktopSessionToken) {
    if (getDesktopSessionToken() !== rejectedDesktopSessionToken) return;
    const sessionLost = await confirmSessionLost();
    if (!sessionLost || getConfiguredDesktopApiBaseUrl() !== baseUrl
      || getDesktopSessionToken() !== rejectedDesktopSessionToken) return;
    clearCachedDesktopSession();
    desktopSessionRejected = true;
    window.dispatchEvent(new CustomEvent("edgeever:unauthorized"));
    return;
  }

  const sessionLost = await confirmSessionLost();
  if (!sessionLost || getConfiguredDesktopApiBaseUrl() !== baseUrl) return;

  if (isDesktop) {
    clearCachedDesktopSession();
    desktopSessionRejected = true;
  }
  window.dispatchEvent(new CustomEvent("edgeever:unauthorized"));
};

const beforeRequest = ({ path }: EdgeEverClientRequestContext) => {
  const isDesktop = Boolean(typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable);
  if (isDesktop && desktopSessionRejected && !isDesktopPublicRequest(path)) {
    throw new ApiRequestError("Authentication required", 401, "unauthorized");
  }
};

const handleUnauthorized = ({ path, token }: EdgeEverClientRequestContext) => {
  if (isLoginRequest(path) || path === "/api/v1/auth/logout"
    || path.startsWith("/api/public/") || typeof window === "undefined") return;
  // getSession handles its own response. A failed probe is not evidence of
  // rejection and must not launch a second probe that can race a new login.
  if (path === "/api/v1/auth/session") return;
  const isDesktop = Boolean(window.edgeeverDesktop?.isAvailable);
  void notifyUnauthorized(isDesktop, token);
};

const toUint8Array = (bytes: ArrayBuffer | Uint8Array | undefined) => {
  if (!bytes) return new Uint8Array();
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
};

const desktopProviderFetch: typeof fetch = async (input, init) => {
  init?.signal?.throwIfAborted();
  const bridge = window.edgeeverDesktop;
  if (!bridge?.openAiProviderStream || !bridge.onAiProviderStreamChunk) {
    throw new TypeError("Desktop AI transport is unavailable.");
  }
  const url = typeof input === "string"
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((value, key) => {
    headers[key] = value;
  });
  let bodyBytes: Uint8Array | undefined;
  if (init?.body instanceof FormData) {
    const multipart = new Request(url, { method: init.method ?? "POST", headers, body: init.body });
    multipart.headers.forEach((value, key) => { headers[key] = value; });
    bodyBytes = new Uint8Array(await multipart.arrayBuffer());
  }
  init?.signal?.throwIfAborted();
  const requestId = crypto.randomUUID();
  const pending: Array<{ type: "data" | "end" | "error"; bytes?: ArrayBuffer | Uint8Array; message?: string }> = [];
  let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
  let cleanup = () => {};
  const stop = bridge.onAiProviderStreamChunk((id, chunk) => {
    if (id !== requestId) return;
    if (!streamController) {
      pending.push(chunk);
      return;
    }
    if (chunk.type === "data") streamController.enqueue(toUint8Array(chunk.bytes));
    else {
      if (chunk.type === "end") streamController.close();
      else streamController.error(new Error(chunk.message || "AI provider request failed."));
      cleanup();
    }
  });
  const abort = () => {
    bridge.cancelAiProviderStream(requestId);
    const reason = init?.signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
    if (streamController) streamController.error(reason);
    else pending.push({ type: "error", message: String(reason) });
    cleanup();
  };
  cleanup = () => {
    stop();
    init?.signal?.removeEventListener("abort", abort);
  };
  init?.signal?.addEventListener("abort", abort, { once: true });
  try {
    const opened = await bridge.openAiProviderStream(requestId, {
      url,
      method: init?.method,
      headers,
      body: typeof init?.body === "string" ? init.body : "",
      ...(bodyBytes ? { bodyBytes } : {}),
    });
    init?.signal?.throwIfAborted();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        for (const chunk of pending) {
          if (chunk.type === "data") controller.enqueue(toUint8Array(chunk.bytes));
          else {
            if (chunk.type === "end") controller.close();
            else controller.error(new Error(chunk.message || "AI provider request failed."));
            cleanup();
            break;
          }
        }
        pending.length = 0;
      },
      cancel() {
        abort();
      },
    });
    return new Response(body, { status: opened.status, headers: opened.headers });
  } catch (error) {
    cleanup();
    throw error;
  }
};

const desktopAiDirectEnabled = Boolean(
  (typeof __EDGEEVER_DESKTOP_BUILD__ !== "undefined" && __EDGEEVER_DESKTOP_BUILD__)
  || (typeof window !== "undefined" && window.edgeeverDesktop?.openAiProviderStream),
);

/** Native clients connect directly; Web can relay initial network/CORS failures. */
export const directProviderFetch: typeof fetch = (input, init) =>
  client.fetchAiProvider(input, init);

type WebCompanionAttachmentTools = ReturnType<
  typeof import("./companion-local-tools").createWebCompanionAttachmentTools
>;
let companionAttachmentToolsPromise: Promise<WebCompanionAttachmentTools> | null = null;
const loadCompanionAttachmentTools = () => {
  companionAttachmentToolsPromise ??= import("./companion-local-tools").then(({ createWebCompanionAttachmentTools }) =>
    createWebCompanionAttachmentTools({
      getResourceResponse: (path, init) => client.getResourceResponse(path, init),
    }),
  );
  return companionAttachmentToolsPromise;
};
const companionAttachmentTools: WebCompanionAttachmentTools = {
  readResource: async (input) => (await loadCompanionAttachmentTools()).readResource(input),
  transcribeResource: async (input) => (await loadCompanionAttachmentTools()).transcribeResource(input),
};

const apiFetch: typeof fetch = async (input, init) => {
  const scope = `${getConfiguredDesktopApiBaseUrl()}\0${getDesktopSessionToken() ?? ""}`;
  const response = await globalThis.fetch(input, init);
  if (scope === `${getConfiguredDesktopApiBaseUrl()}\0${getDesktopSessionToken() ?? ""}`) {
    observeCloudEntitlementResponse({
      scope,
      url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      response,
    });
  }
  return response;
};

const client = createEdgeEverClient({
  baseUrl: getConfiguredDesktopApiBaseUrl,
  token: getDesktopSessionToken,
  fetch: apiFetch,
  beforeRequest,
  shouldAttachToken: (path) => !isLoginRequest(path),
  onUnauthorized: handleUnauthorized,
  localDecisionModel: typeof window !== "undefined" ? window.edgeeverDesktop?.decisionModel : undefined,
  directAiGeneration: desktopAiDirectEnabled,
  allowAiServerFallback: !desktopAiDirectEnabled,
  providerFetch: desktopAiDirectEnabled ? desktopProviderFetch : undefined,
  companionAttachmentTools,
});

export const openPosterRenderEvents = () => {
  const url = new URL(`${getConfiguredDesktopApiBaseUrl()}${POSTER_RENDER_EVENTS_PATH}`, window.location.href);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Poster render events require an HTTP instance URL.");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const protocols = [POSTER_RENDER_EVENTS_PROTOCOL];
  const token = getDesktopSessionToken();
  if (token) protocols.push(`${POSTER_RENDER_SESSION_PROTOCOL_PREFIX}${token}`);
  return new WebSocket(url, protocols);
};

export const api = {
  ...client,

  getSession: async () => {
    const baseUrl = getConfiguredDesktopApiBaseUrl();
    const token = getDesktopSessionToken();
    let session: AuthSession;
    try {
      session = await client.getSession(typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable
        ? { signal: AbortSignal.timeout(8_000) }
        : undefined);
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new TypeError("Desktop instance session request timed out");
      }
      if (error instanceof ApiRequestError && error.status === 401
        && getConfiguredDesktopApiBaseUrl() === baseUrl && getDesktopSessionToken() === token) {
        if (typeof window !== "undefined") {
          if (window.edgeeverDesktop?.isAvailable) {
            clearCachedDesktopSession();
            desktopSessionRejected = true;
          }
        }
      }
      throw error;
    }
    if (!isAuthSession(session)) throw new SyntaxError("Invalid authentication session response");
    if (getConfiguredDesktopApiBaseUrl() !== baseUrl || getDesktopSessionToken() !== token) {
      throw new Error("Authentication context changed while checking the session");
    }
    if (
      typeof window !== "undefined"
      && window.edgeeverDesktop?.isAvailable
      && !session.authenticated
      && getDesktopSessionToken()
    ) {
      clearCachedDesktopSession();
      desktopSessionRejected = true;
    }
    return session;
  },

  logout: async () => {
    const bridge = typeof window !== "undefined" ? window.edgeeverDesktop : undefined;
    if (!bridge?.isAvailable) return client.logout();
    try {
      await client.logout({ signal: AbortSignal.timeout(3_000) });
    } catch {
      // A retired or unavailable instance must not trap the user in this account.
      // Its server-side session may remain active until it expires or is revoked.
    }
    // Wait for native credential/cookie removal; failure must leave a retryable UI.
    await bridge.clearSessionToken();
    desktopSessionToken = null;
    window.localStorage.removeItem(DESKTOP_SESSION_STORAGE_KEY);
    return { ok: true as const };
  },

  login: async (payload: { username: string; password: string; locale?: string }) => {
    // The second factor must present the same device id as the password step,
    // even when storage is unavailable and each call would mint a new one.
    const deviceId = getOrCreateClientDeviceId();
    mfaLoginDeviceId = deviceId;
    const session = await client.login({ ...payload, deviceId });
    desktopSessionRejected = false;
    return session;
  },

  completeMfaLogin: async (payload: { challengeToken: string; code?: string; recoveryCode?: string; locale?: string }) => {
    const session = await client.completeMfaLogin({
      ...payload,
      deviceId: mfaLoginDeviceId ?? getOrCreateClientDeviceId(),
    });
    desktopSessionRejected = false;
    return session;
  },

  resolveVideoShortUrl: async (rawUrl: string): Promise<{ resolvedUrl: string } | null> => {
    const bridge = typeof window !== "undefined" ? window.edgeeverDesktop : undefined;
    if (bridge?.resolveVideoShortUrl) {
      try {
        const result = await bridge.resolveVideoShortUrl(rawUrl);
        if (result?.resolvedUrl) return result;
      } catch {
        // Fall through to the configured server when Desktop IPC cannot resolve it.
      }
    }
    try {
      const token = getDesktopSessionToken();
      const baseUrl = getConfiguredDesktopApiBaseUrl();
      const response = await fetch(`${baseUrl}/api/v1/video/resolve?url=${encodeURIComponent(rawUrl)}`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return null;
      const data = await response.json() as { resolvedUrl?: unknown };
      return typeof data.resolvedUrl === "string" && data.resolvedUrl ? { resolvedUrl: data.resolvedUrl } : null;
    } catch {
      return null;
    }
  },

  fetchLinkPreview: async (rawUrl: string): Promise<{
    url: string;
    title: string;
    description: string;
    faviconUrl: string;
    imageUrl: string;
    fallback?: boolean;
  } | null> => {
    const bridge = typeof window !== "undefined" ? window.edgeeverDesktop : undefined;
    if (bridge?.fetchLinkPreview) {
      try {
        const result = await bridge.fetchLinkPreview(rawUrl);
        if (result?.url) return result;
      } catch {
        // Fall through to server preview endpoint when Desktop IPC cannot reach it.
      }
    }
    try {
      const token = getDesktopSessionToken();
      const baseUrl = getConfiguredDesktopApiBaseUrl();
      const response = await fetch(`${baseUrl}/api/v1/links/preview?url=${encodeURIComponent(rawUrl)}`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: AbortSignal.timeout(6_000),
      });
      if (!response.ok) return null;
      const data = await response.json() as {
        url?: unknown;
        title?: unknown;
        description?: unknown;
        faviconUrl?: unknown;
        imageUrl?: unknown;
        fallback?: unknown;
      };
      if (typeof data.url !== "string" || !data.url) return null;
      return {
        url: data.url,
        title: typeof data.title === "string" ? data.title : "",
        description: typeof data.description === "string" ? data.description : "",
        faviconUrl: typeof data.faviconUrl === "string" ? data.faviconUrl : "",
        imageUrl: typeof data.imageUrl === "string" ? data.imageUrl : "",
        ...(typeof data.fallback === "boolean" ? { fallback: data.fallback } : {}),
      };
    } catch {
      return null;
    }
  },
};

let mfaLoginDeviceId: string | null = null;

/** Freeze destination/authentication for this foreground import, not other callers. */
export const createNoteImportClient = (signal: AbortSignal, accountId: string | null, isCurrent: () => boolean) => {
  const baseUrl = getConfiguredDesktopApiBaseUrl();
  const token = getDesktopSessionToken();
  let importContext: string | undefined;
  return createEdgeEverClient({
    baseUrl,
    token,
    fetch: async (url, init) => {
      if (!isCurrent() || getConfiguredDesktopApiBaseUrl() !== baseUrl || getDesktopSessionToken() !== token) {
        throw new DOMException("importIdentityChanged", "AbortError");
      }
      const headers = new Headers(init?.headers);
      if (importContext) headers.set("x-edgeever-import-context", importContext);
      const response = await fetch(url, { ...init, headers, signal: init?.method === "DELETE" ? undefined : signal });
      if (String(url).split("?")[0].endsWith("/api/v1/imports/capabilities") && response.ok) {
        const capability = await response.clone().json() as { importContext?: string; accountId?: string | null };
        if (capability.accountId !== accountId || !capability.importContext) throw new Error("importIdentityChanged");
        importContext = capability.importContext;
      }
      return response;
    },
  });
};

/**
 * Return a valid cached desktop session immediately at startup so the workspace
 * opens offline-first while `getWorkspaceSession` revalidates in the background.
 */
export const getInitialDesktopWorkspaceSession = (): AuthSession | undefined => {
  if (typeof window === "undefined" || !window.edgeeverDesktop?.isAvailable) return undefined;
  if (!getConfiguredDesktopApiBaseUrl() || desktopSessionRejected) return undefined;
  const cached = getCachedDesktopSession();
  if (!cached || !isAuthSession(cached) || !cached.authenticated || cached.mfaRebindRequired) {
    return undefined;
  }
  return cached;
};

/** Keep an established desktop account usable when its server is unavailable. */
export const getWorkspaceSession = async (): Promise<AuthSession> => {
  const baseUrl = getConfiguredDesktopApiBaseUrl();
  const token = getDesktopSessionToken();
  try {
    const session = await api.getSession();
    if (session.authenticated) await cacheDesktopSession(session);
    else clearCachedDesktopSession();
    return session;
  } catch (error) {
    const cached = getCachedDesktopSession();
    // Let the session query finish normally on an explicit rejection instead
    // of clearing the very query that is resolving it.
    if (error instanceof ApiRequestError && error.status === 401
      && baseUrl === getConfiguredDesktopApiBaseUrl() && !getDesktopSessionToken()) {
      return { authRequired: true, authenticated: false, demoMode: false, user: null };
    }
    const unavailable = error instanceof TypeError || error instanceof SyntaxError
      || (error instanceof ApiRequestError && (error.status >= 500 || error.status === 408 || error.status === 429));
    if (unavailable && cached?.authenticated && isAuthSession(cached)
      && baseUrl === getConfiguredDesktopApiBaseUrl() && token === getDesktopSessionToken()) {
      return cached;
    }
    throw error;
  }
};
