import { createMobileEdgeEverClient, type MobileEdgeEverClient } from "@edgeever/client/mobile";
import { clearMobileAttachmentCache } from "./mobile-attachments";
import { resolveInstanceUrlInput, type AuthSession, type AuthUser, type CloudInstanceInfo } from "@edgeever/shared/mobile-native";
import { useQueryClient } from "@tanstack/react-query";
import { fetch as expoFetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { formatMobileLoginError, MISSING_MOBILE_SESSION_MESSAGE } from "./login-error";
import {
  CLOUD_ENTITLEMENT_HEADER,
  createMobileCloudEntitlementTracker,
  extractRequestPathname,
} from "./mobile-cloud-entitlement";
import { runMobileCloudOAuth, type MobileCloudOAuthProvider } from "./mobile-cloud-oauth";
import type { MobileLocale } from "./mobile-locale";
import { writeMobileLastInstanceUrl } from "./preferences";
import { reportMobileTelemetry } from "./telemetry";

const SESSION_KEY = "edgeever.mobile.session";
const DEVICE_ID_KEY = "edgeever.mobile.device-id";

const getOrCreateDeviceId = async () => {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (existing) return existing;

  const randomPart = `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const deviceId = `mobile-${Date.now().toString(36)}-${randomPart}`;
  await SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId);
  return deviceId;
};

export type MobileSession = {
  baseUrl: string;
  token: string;
  user: AuthUser | null;
  /** Signed in with a recovery code: only the forced TOTP rebind screen may show. */
  mfaRebindRequired?: boolean;
  /** Present when connected to a managed EdgeEver Cloud instance; absent on self-hosted instances. */
  cloud?: CloudInstanceInfo | null;
  readOnly?: boolean;
  publicSharingEnabled?: boolean;
  storageQuotaBytes?: number | null;
  storageUsedBytes?: number | null;
  /** Last observed `X-EdgeEver-Cloud-Entitlement` header for cross-device subscription sync. */
  entitlementFingerprint?: string | null;
};

export type MfaSignInInput = {
  baseUrl: string;
  challengeToken: string;
  code?: string;
  recoveryCode?: string;
  locale?: string;
};

export type MobileCloudOAuthProgress = {
  provider: MobileCloudOAuthProvider;
  stage: "authorizing" | "completing";
};

type SessionContextValue = {
  isLoading: boolean;
  session: MobileSession | null;
  client: MobileEdgeEverClient | null;
  cloudOAuthProgress: MobileCloudOAuthProgress | null;
  cloudOAuthError: string | null;
  clearCloudOAuthError: () => void;
  /** Throws the login error; `getMfaChallenge(error)` tells when a second step is needed. */
  signIn: (input: { baseUrl: string; username: string; password: string; locale?: string }) => Promise<void>;
  /** Completes sign-in using a PKCE-exchanged bearer token. */
  signInWithCloudToken: (input: { baseUrl: string; sessionToken: string }) => Promise<void>;
  /** Runs the full browser PKCE OAuth flow and persists progress across route transitions. */
  signInWithCloudOAuth: (input: {
    provider: MobileCloudOAuthProvider;
    locale: MobileLocale;
    redirectUri?: string;
    openAuthSessionAsync: (url: string, redirectUrl: string) => Promise<{ type: string; url?: string }>;
    onCompleting?: () => void;
  }) => Promise<void>;
  /** Second login step. Uses a client without `onUnauthorized`, so a 401 never drops a session. */
  completeMfaSignIn: (input: MfaSignInInput) => Promise<void>;
  /** Replaces the restricted session with the rotated token returned by `confirmTotpSetup`. */
  finishMfaRebind: (sessionToken?: string) => Promise<void>;
  /** Refreshes session metadata (cloud plan, quota, read-only state) from `/api/v1/auth/session`. */
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
};

/** Detects 403 `mfa_rebind_required` and `X-EdgeEver-Cloud-Entitlement` changes without consuming the SDK body. */
const createRebindAwareFetch = (
  onRebindRequired: () => void,
  onEntitlementHeader?: (pathname: string, headerValue: string | null) => void,
): typeof fetch =>
  (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const response = await expoFetch(input as string, init as Parameters<typeof expoFetch>[1]);
    if (response.status === 403) {
      try {
        const body = await response.clone().json() as { error?: { code?: string } } | null;
        if (body?.error?.code === "mfa_rebind_required") onRebindRequired();
      } catch {
        // Not JSON: an ordinary 403 for the caller to handle.
      }
    }
    if (response.status !== 401 && onEntitlementHeader) {
      const headerValue = response.headers.get(CLOUD_ENTITLEMENT_HEADER);
      if (headerValue) {
        onEntitlementHeader(extractRequestPathname(input), headerValue);
      }
    }
    return response;
  }) as typeof fetch;

const SessionContext = createContext<SessionContextValue | null>(null);

export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(true);
  const [session, setSession] = useState<MobileSession | null>(null);
  const [cloudOAuthProgress, setCloudOAuthProgress] = useState<MobileCloudOAuthProgress | null>(null);
  const [cloudOAuthError, setCloudOAuthError] = useState<string | null>(null);
  const cloudOAuthInFlightRef = useRef(false);

  useEffect(() => {
    let mounted = true;

    SecureStore.getItemAsync(SESSION_KEY)
      .then((value) => {
        if (!mounted || !value) {
          return;
        }

        const restored = JSON.parse(value) as MobileSession;
        setSession(restored);
        if (restored.baseUrl) {
          void writeMobileLastInstanceUrl(restored.baseUrl);
          void reportMobileTelemetry({ baseUrl: restored.baseUrl, authToken: restored.token });
        }
      })
      .finally(() => {
        if (mounted) {
          setIsLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  const sessionRef = useRef<MobileSession | null>(null);
  sessionRef.current = session;
  const entitlementTrackerRef = useRef(createMobileCloudEntitlementTracker());
  const entitlementRefreshInFlightRef = useRef(false);

  const sessionScope = session ? `${session.baseUrl}\0${session.token}` : null;
  entitlementTrackerRef.current.syncScope({
    scope: sessionScope,
    persistedFingerprint: session?.entitlementFingerprint,
  });

  const persistSession = useCallback(async (nextSession: MobileSession) => {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
  }, []);

  const markRebindRequired = useCallback(() => {
    const current = sessionRef.current;
    if (!current || current.mfaRebindRequired) return;
    void persistSession({ ...current, mfaRebindRequired: true });
  }, [persistSession]);

  const refreshCloudEntitlementSession = useCallback(async (observedFingerprint?: string) => {
    const current = sessionRef.current;
    if (!current || entitlementRefreshInFlightRef.current) return;
    entitlementRefreshInFlightRef.current = true;
    const expectedBaseUrl = current.baseUrl;
    const expectedToken = current.token;
    let latestFingerprint = observedFingerprint ?? current.entitlementFingerprint ?? "";
    try {
      const refreshClient = createMobileEdgeEverClient({
        baseUrl: expectedBaseUrl,
        token: expectedToken,
        fetch: (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          const response = await expoFetch(input as string, init as Parameters<typeof expoFetch>[1]);
          const header = response.headers.get(CLOUD_ENTITLEMENT_HEADER)?.trim();
          if (header) latestFingerprint = header;
          return response;
        }) as typeof fetch,
      });
      const authSession = await refreshClient.getSession();
      const latest = sessionRef.current;
      if (!latest || latest.baseUrl !== expectedBaseUrl || latest.token !== expectedToken || !authSession.authenticated) {
        return;
      }
      if (latestFingerprint) {
        entitlementTrackerRef.current.observe({
          scope: `${expectedBaseUrl}\0${expectedToken}`,
          pathname: "/api/v1/auth/session",
          headerValue: latestFingerprint,
          isCloudSession: Boolean(authSession.cloud ?? latest.cloud),
        });
      }
      await persistSession({
        ...latest,
        user: authSession.user ?? latest.user,
        ...(authSession.mfaRebindRequired ? { mfaRebindRequired: true } : {}),
        cloud: authSession.cloud !== undefined ? authSession.cloud : latest.cloud,
        readOnly: authSession.readOnly !== undefined ? authSession.readOnly : latest.readOnly,
        publicSharingEnabled: authSession.publicSharingEnabled !== undefined
          ? authSession.publicSharingEnabled
          : latest.publicSharingEnabled,
        storageQuotaBytes: authSession.storageQuotaBytes !== undefined
          ? authSession.storageQuotaBytes
          : latest.storageQuotaBytes,
        storageUsedBytes: authSession.storageUsedBytes !== undefined
          ? authSession.storageUsedBytes
          : latest.storageUsedBytes,
        ...(latestFingerprint ? { entitlementFingerprint: latestFingerprint } : {}),
      });
      void queryClient.resetQueries({ queryKey: ["mobile", "cloud-account-status"] });
    } catch {
      // Non-fatal: the next sync/foreground check will pick up later changes.
    } finally {
      entitlementRefreshInFlightRef.current = false;
    }
  }, [persistSession, queryClient]);

  const refreshSession = useCallback(async () => {
    await refreshCloudEntitlementSession();
  }, [refreshCloudEntitlementSession]);

  const handleEntitlementHeader = useCallback((pathname: string, headerValue: string | null) => {
    const current = sessionRef.current;
    if (!current) return;
    const scope = `${current.baseUrl}\0${current.token}`;
    const observation = entitlementTrackerRef.current.observe({
      scope,
      pathname,
      headerValue,
      isCloudSession: Boolean(current.cloud),
    });
    if (observation.shouldRefresh && observation.fingerprint) {
      void refreshCloudEntitlementSession(observation.fingerprint);
    }
  }, [refreshCloudEntitlementSession]);

  const client = useMemo(() => {
    if (!session) {
      return null;
    }

    return createMobileEdgeEverClient({
      baseUrl: session.baseUrl,
      token: session.token,
      fetch: createRebindAwareFetch(markRebindRequired, handleEntitlementHeader),
      directAiGeneration: true,
      onUnauthorized: () => {
        entitlementTrackerRef.current.reset();
        queryClient.clear();
        setSession(null);
        void SecureStore.deleteItemAsync(SESSION_KEY);
      },
    });
  }, [handleEntitlementHeader, markRebindRequired, queryClient, session]);

  const acceptAuthSession = useCallback(async (
    baseUrl: string,
    authSession: AuthSession,
    entitlementFingerprint?: string | null,
  ) => {
    if (!authSession.authenticated || !authSession.sessionToken) {
      throw new Error(MISSING_MOBILE_SESSION_MESSAGE);
    }

    entitlementTrackerRef.current.reset();
    queryClient.clear();
    await persistSession({
      baseUrl,
      token: authSession.sessionToken,
      user: authSession.user,
      ...(authSession.mfaRebindRequired ? { mfaRebindRequired: true } : {}),
      ...(authSession.cloud ? { cloud: authSession.cloud } : {}),
      ...(authSession.readOnly !== undefined ? { readOnly: authSession.readOnly } : {}),
      ...(authSession.publicSharingEnabled !== undefined ? { publicSharingEnabled: authSession.publicSharingEnabled } : {}),
      ...(authSession.storageQuotaBytes !== undefined ? { storageQuotaBytes: authSession.storageQuotaBytes } : {}),
      ...(authSession.storageUsedBytes !== undefined ? { storageUsedBytes: authSession.storageUsedBytes } : {}),
      ...(entitlementFingerprint ? { entitlementFingerprint } : {}),
    });
    void writeMobileLastInstanceUrl(baseUrl);
    void reportMobileTelemetry({ baseUrl, authToken: authSession.sessionToken });
  }, [persistSession, queryClient]);

  const signIn = useCallback(async (input: { baseUrl: string; username: string; password: string; locale?: string }) => {
    const baseUrl = normalizeInstanceUrl(resolveInstanceUrlInput(input.baseUrl));
    const deviceId = await getOrCreateDeviceId();
    const loginClient = createMobileEdgeEverClient({ baseUrl, fetch: expoFetch as typeof fetch });
    const authSession = await loginClient.login({
      username: input.username,
      password: input.password,
      deviceId,
      locale: input.locale,
    });

    await acceptAuthSession(baseUrl, authSession);
  }, [acceptAuthSession]);

  const signInWithCloudToken = useCallback(async (input: { baseUrl: string; sessionToken: string }) => {
    const baseUrl = normalizeInstanceUrl(input.baseUrl);
    const token = input.sessionToken.trim();
    if (!token) {
      throw new Error(MISSING_MOBILE_SESSION_MESSAGE);
    }
    let entitlementFingerprint: string | null = null;
    const verifyClient = createMobileEdgeEverClient({
      baseUrl,
      token,
      fetch: (async (fetchInput: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const response = await expoFetch(fetchInput as string, init as Parameters<typeof expoFetch>[1]);
        const header = response.headers.get(CLOUD_ENTITLEMENT_HEADER)?.trim();
        if (header) entitlementFingerprint = header;
        return response;
      }) as typeof fetch,
    });
    const authSession = await verifyClient.getSession();
    await acceptAuthSession(baseUrl, { ...authSession, sessionToken: token }, entitlementFingerprint);
  }, [acceptAuthSession]);

  const clearCloudOAuthError = useCallback(() => {
    setCloudOAuthError(null);
  }, []);

  const signInWithCloudOAuth = useCallback(async (input: {
    provider: MobileCloudOAuthProvider;
    locale: MobileLocale;
    redirectUri?: string;
    openAuthSessionAsync: (url: string, redirectUrl: string) => Promise<{ type: string; url?: string }>;
    onCompleting?: () => void;
  }) => {
    if (cloudOAuthInFlightRef.current) return;
    cloudOAuthInFlightRef.current = true;
    setCloudOAuthError(null);
    setCloudOAuthProgress({ provider: input.provider, stage: "authorizing" });
    try {
      const deviceId = await getOrCreateDeviceId();
      const result = await runMobileCloudOAuth({
        provider: input.provider,
        locale: input.locale,
        redirectUri: input.redirectUri,
        deviceId,
        platformOs: Platform.OS,
        openAuthSessionAsync: input.openAuthSessionAsync,
        onCallbackReceived: () => {
          setCloudOAuthProgress({ provider: input.provider, stage: "completing" });
          input.onCompleting?.();
        },
        fetchImpl: expoFetch as typeof fetch,
      });
      if (!result.ok) {
        if (result.code !== "oauth_cancelled") {
          setCloudOAuthError("登录未完成，请稍后重试。");
        }
        return;
      }
      await signInWithCloudToken({
        baseUrl: result.instanceUrl,
        sessionToken: result.sessionToken,
      });
    } catch (oauthError) {
      setCloudOAuthError(formatMobileLoginError(oauthError, input.locale));
    } finally {
      cloudOAuthInFlightRef.current = false;
      setCloudOAuthProgress(null);
    }
  }, [signInWithCloudToken]);

  const completeMfaSignIn = useCallback(async (input: MfaSignInInput) => {
    const baseUrl = normalizeInstanceUrl(resolveInstanceUrlInput(input.baseUrl));
    // The challenge is bound to the device id sent with the password step.
    const deviceId = await getOrCreateDeviceId();
    const loginClient = createMobileEdgeEverClient({ baseUrl, fetch: expoFetch as typeof fetch });
    const authSession = await loginClient.completeMfaLogin({
      challengeToken: input.challengeToken,
      ...(input.recoveryCode ? { recoveryCode: input.recoveryCode } : { code: input.code }),
      deviceId,
      locale: input.locale,
    });
    await acceptAuthSession(baseUrl, authSession);
  }, [acceptAuthSession]);

  const finishMfaRebind = useCallback(async (sessionToken?: string) => {
    const current = sessionRef.current;
    if (!current) return;
    const token = sessionToken || current.token;
    const refreshClient = createMobileEdgeEverClient({ baseUrl: current.baseUrl, token, fetch: expoFetch as typeof fetch });
    const authSession = await refreshClient.getSession().catch(() => null);
    queryClient.clear();
    await persistSession({
      baseUrl: current.baseUrl,
      token,
      user: authSession?.user ?? current.user,
      ...(authSession?.mfaRebindRequired ? { mfaRebindRequired: true } : {}),
      ...(authSession?.cloud ?? current.cloud ? { cloud: authSession?.cloud ?? current.cloud } : {}),
      ...(authSession?.readOnly !== undefined ? { readOnly: authSession.readOnly } : current.readOnly !== undefined ? { readOnly: current.readOnly } : {}),
      ...(authSession?.publicSharingEnabled !== undefined ? { publicSharingEnabled: authSession.publicSharingEnabled } : current.publicSharingEnabled !== undefined ? { publicSharingEnabled: current.publicSharingEnabled } : {}),
      ...(authSession?.storageQuotaBytes !== undefined ? { storageQuotaBytes: authSession.storageQuotaBytes } : current.storageQuotaBytes !== undefined ? { storageQuotaBytes: current.storageQuotaBytes } : {}),
      ...(authSession?.storageUsedBytes !== undefined ? { storageUsedBytes: authSession.storageUsedBytes } : current.storageUsedBytes !== undefined ? { storageUsedBytes: current.storageUsedBytes } : {}),
    });
  }, [persistSession, queryClient]);

  const signOut = useCallback(async () => {
    if (client) {
      await client.logout().catch(() => undefined);
    }

    await clearMobileAttachmentCache().catch(() => undefined);
    entitlementTrackerRef.current.reset();
    queryClient.clear();
    await SecureStore.deleteItemAsync(SESSION_KEY);
    setSession(null);
  }, [client, queryClient]);

  const value = useMemo(
    () => ({
      isLoading,
      session,
      client,
      cloudOAuthProgress,
      cloudOAuthError,
      clearCloudOAuthError,
      signIn,
      signInWithCloudToken,
      signInWithCloudOAuth,
      completeMfaSignIn,
      finishMfaRebind,
      refreshSession,
      signOut,
    }),
    [clearCloudOAuthError, client, cloudOAuthError, cloudOAuthProgress, completeMfaSignIn, finishMfaRebind, isLoading, refreshSession, session, signIn, signInWithCloudOAuth, signInWithCloudToken, signOut]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
};

export const useSession = () => {
  const context = useContext(SessionContext);

  if (!context) {
    throw new Error("useSession must be used inside SessionProvider");
  }

  return context;
};

const normalizeInstanceUrl = (value: string) => {
  const trimmed = value.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProtocol.replace(/\/+$/, "");
};
