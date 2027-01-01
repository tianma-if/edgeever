import { WorkspaceApp, EditorPane, NotebookPane } from "@/lib/workspace-panes";
import { lazy, Suspense, useEffect, useState } from "react";
import { type QueryClient, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Navigate, Route, Routes, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  acceptDesktopOAuthSession,
  api,
  cacheDesktopSession,
  clearCachedDesktopSession,
  getConfiguredDesktopApiBaseUrl,
  getInitialDesktopWorkspaceSession,
  getWorkspaceSession,
  saveDesktopApiBaseUrl,
} from "@/lib/api";
import {
  buildSessionEntitlementSignature,
  clearPendingCloudBillingReturn,
  CLOUD_ENTITLEMENT_CHANGED_EVENT,
  resetCloudEntitlementTracker,
  startCloudBillingReturnListener,
  syncCloudEntitlementSessionSignature,
} from "@/lib/cloud-entitlement-sync";
import { classifyLoginError, getLoginProblemMessageKey } from "@/lib/login-error";
import { EVERNOTE_MIGRATION_PATH } from "@/lib/routes";
import { syncPublishedNoteBodyFont } from "@/lib/published-note-body-font";
import { getNoteWindowMemoId } from "@/lib/desktop-note-windows";
import { resetRememberedCodeBlockLanguage } from "@/lib/code-block-language-memory";
import { ApiRequestError, getMfaChallenge } from "@edgeever/client";
import type { AuthSession, MfaChallenge } from "@edgeever/shared";
import { twoFactorErrorKey } from "@/components/two-factor/TwoFactorSteps";
import { withEnvironmentTitlePrefix } from "@/lib/environment-title";

const EvernoteImportGuidePane = lazy(() =>
  import("@/components/EvernoteImportGuidePane").then((module) => ({ default: module.EvernoteImportGuidePane }))
);
const TotpRebindScreen = lazy(() => import("@/components/TotpRebindScreen").then((module) => ({ default: module.TotpRebindScreen })));
const LoginScreen = lazy(() => import("@/components/LoginScreen").then((module) => ({ default: module.LoginScreen })));
const WORKSPACE_HINT = "edgeever.workspace-visited";
const sessionOptions = { queryKey: ["auth", "session"], queryFn: getWorkspaceSession, retry: false };

export function warmWebWorkspace(client: QueryClient) {
  // The mounted query shares this in-flight request with language initialization.
  void client.prefetchQuery(sessionOptions);
  try {
    if (!localStorage.getItem(WORKSPACE_HINT)) return;
  } catch {
    return;
  }
  // The hint carries no identity. Only open the database connection here.
  // Reading records and mounting the workspace still require a valid session.
  void WorkspaceApp.preload().catch(() => undefined);
  void NotebookPane.preload().catch(() => undefined);
  if (location.pathname === "/" || location.pathname.startsWith("/notes/")) void EditorPane.preload().catch(() => undefined);
  void import("@/lib/local-db").then(({ localDb }) => localDb.open()).catch(() => undefined);
}

const PublicNotebookSharePage = lazy(() => import("@/components/PublicNotebookSharePage").then(module => ({ default: module.PublicNotebookSharePage })));
const PublicSharePage = lazy(() => import("@/components/PublicSharePage").then((module) => ({ default: module.PublicSharePage })));
const PublicTableFormPage = lazy(() => import("@/components/PublicTableFormPage").then((module) => ({ default: module.PublicTableFormPage })));
const NoteWindowApp = lazy(() => import("@/components/NoteWindowApp").then((module) => ({ default: module.NoteWindowApp })));
const NotebookSiteManagementPage = lazy(() => import("@/components/NotebookSiteManagementPage").then((module) => ({ default: module.NotebookSiteManagementPage })));
const OAuthAuthorizePage = lazy(() => import("@/components/OAuthAuthorizePage").then((module) => ({ default: module.OAuthAuthorizePage })));

export const AuthLoadingScreen = ({ title = "EdgeEver", detail }: { title?: string; detail?: string }) => {
  const { t } = useTranslation();
  const statusDetail = detail ?? `${t("common.loading")}…`;

  return (
    <div className="flex h-[100dvh] items-center justify-center bg-workspace-canvas px-6 text-center text-foreground">
      <div className="edgeever-mac-floating-drag-strip" aria-hidden="true" />
      <div role="status" aria-live="polite" className="flex flex-col items-center">
        <Loader2 aria-hidden="true" className="mb-3 h-5 w-5 animate-spin text-muted-foreground motion-reduce:animate-none" />
        <div className="text-sm font-semibold tracking-tight">{title}</div>
        {statusDetail && <div className="mt-1.5 text-xs text-muted-foreground">{statusDetail}</div>}
      </div>
    </div>
  );
};

const EvernoteMigrationRoute = () => {
  const navigate = useNavigate();

  return (
    <Suspense fallback={<AuthLoadingScreen />}>
      <EvernoteImportGuidePane
        onClose={() => {
          if (window.opener) {
            window.close();
            return;
          }

          navigate("/");
        }}
      />
    </Suspense>
  );
};

const AuthenticatedWorkspace = ({
  siteManagement = false,
  oauthAuthorize = false,
}: {
  siteManagement?: boolean;
  oauthAuthorize?: boolean;
}) => {
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const desktopBridge = window.edgeeverDesktop;
  const [desktopScopeReady, setDesktopScopeReady] = useState(() => !desktopBridge?.isAvailable);
  const [desktopScopeError, setDesktopScopeError] = useState<Error | null>(null);
  const [desktopScopeAttempt, setDesktopScopeAttempt] = useState(0);
  const configuredDesktopApiBaseUrl = getConfiguredDesktopApiBaseUrl();

  const sessionQuery = useQuery({
    ...sessionOptions,
    initialData: getInitialDesktopWorkspaceSession,
    initialDataUpdatedAt: 0,
    enabled: !desktopBridge?.isAvailable || Boolean(configuredDesktopApiBaseUrl),
  });

  useEffect(() => {
    if (desktopBridge?.isAvailable || siteManagement || !sessionQuery.data) return;
    try {
      if (sessionQuery.data.authenticated) localStorage.setItem(WORKSPACE_HINT, "1");
      else localStorage.removeItem(WORKSPACE_HINT);
    } catch {
      // Storage can be disabled without affecting sign-in.
    }
  }, [desktopBridge?.isAvailable, siteManagement, sessionQuery.data]);

  const desktopAccountId = sessionQuery.data?.authenticated ? sessionQuery.data.user?.id ?? null : null;
  const isDemoSession = sessionQuery.data?.demoMode ?? false;

  useEffect(() => {
    if (!desktopAccountId || isDemoSession) return;
    void syncPublishedNoteBodyFont();
  }, [desktopAccountId, isDemoSession]);

  const sessionUserId = sessionQuery.data?.user?.id ?? null;
  const sessionCloudName = sessionQuery.data?.authenticated ? sessionQuery.data.cloud?.name?.trim() || null : null;
  const sessionEntitlementSignature = buildSessionEntitlementSignature(sessionQuery.data);
  const isCloudSession = Boolean(sessionQuery.data?.authenticated && sessionQuery.data.cloud);
  useEffect(() => {
    // Code block language memory lasts for one editing session only.
    resetRememberedCodeBlockLanguage();
  }, [sessionUserId]);

  useEffect(() => {
    const changed = syncCloudEntitlementSessionSignature(sessionEntitlementSignature);
    if (changed) {
      void queryClient.invalidateQueries({ queryKey: ["cloud", "account-status"] });
    }
  }, [queryClient, sessionEntitlementSignature]);

  useEffect(() => {
    const handleEntitlementChanged = () => {
      void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
      void queryClient.invalidateQueries({ queryKey: ["cloud", "account-status"] });
    };

    window.addEventListener(CLOUD_ENTITLEMENT_CHANGED_EVENT, handleEntitlementChanged);
    return () => window.removeEventListener(CLOUD_ENTITLEMENT_CHANGED_EVENT, handleEntitlementChanged);
  }, [queryClient]);

  useEffect(() => {
    if (!isCloudSession) return;
    return startCloudBillingReturnListener({
      onRefresh: () => {
        void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
      },
    });
  }, [isCloudSession, queryClient]);

  useEffect(() => {
    if (siteManagement || oauthAuthorize) return;
    document.title = withEnvironmentTitlePrefix(sessionCloudName || "EdgeEver", {
      development: import.meta.env.DEV,
      profile: __EDGEEVER_DEVELOPMENT_PROFILE__,
    });
  }, [oauthAuthorize, sessionCloudName, siteManagement]);

  useEffect(() => {
    if (!desktopBridge?.isAvailable || sessionQuery.isLoading) return;
    let active = true;
    setDesktopScopeReady(false);
    setDesktopScopeError(null);
    void desktopBridge.setAccountScope(desktopAccountId).then(
      () => {
        if (active) setDesktopScopeReady(true);
      },
      (error) => {
        console.error("Failed to switch desktop account scope", error);
        if (active) setDesktopScopeError(error instanceof Error ? error : new Error(String(error)));
      },
    );
    return () => {
      active = false;
    };
  }, [desktopAccountId, desktopBridge, desktopScopeAttempt, sessionQuery.isLoading]);

  const [mfaLogin, setMfaLogin] = useState<{ challenge: MfaChallenge; username: string } | null>(null);
  const [mfaExpired, setMfaExpired] = useState(false);
  const [cloudOAuthProvider, setCloudOAuthProvider] = useState<"google" | "apple" | "github" | null>(null);
  const [cloudOAuthError, setCloudOAuthError] = useState<{ message: string; diagnosticCode: string } | null>(null);

  const loginMutation = useMutation({
    mutationFn: async (payload: { instanceUrl?: string; username: string; password: string }) => {
      setMfaExpired(false);
      setCloudOAuthError(null);
      if (desktopBridge?.isAvailable && payload.instanceUrl !== undefined) {
        await saveDesktopApiBaseUrl(payload.instanceUrl);
      }
      const session = await api.login({
        username: payload.username,
        password: payload.password,
        locale: i18n.resolvedLanguage,
      });
      await cacheDesktopSession(session);
      return session;
    },
    onSuccess: (session) => {
      queryClient.clear();
      queryClient.setQueryData(["auth", "session"], session);
    },
    onError: (error, payload) => {
      const challenge = getMfaChallenge(error);
      if (challenge) setMfaLogin({ challenge, username: payload.username });
    },
  });

  const handleCloudOAuthStart = async (provider: "google" | "apple" | "github") => {
    if (!desktopBridge?.startCloudOAuth || cloudOAuthProvider) return;
    setCloudOAuthError(null);
    setMfaExpired(false);
    loginMutation.reset();
    setCloudOAuthProvider(provider);
    try {
      const result = await desktopBridge.startCloudOAuth({
        provider,
        locale: i18n.resolvedLanguage,
      });
      if (!result.ok) {
        if (result.code !== "oauth_cancelled") {
          setCloudOAuthError({
            message: t("login.oauthFailed"),
            diagnosticCode: result.code || "oauth_failed",
          });
        }
        return;
      }
      const session = await acceptDesktopOAuthSession({
        instanceUrl: result.instanceUrl,
        sessionToken: result.sessionToken,
      });
      queryClient.clear();
      queryClient.setQueryData(["auth", "session"], session);
    } catch (error) {
      const message = error instanceof Error && error.message === "Instance change cancelled"
        ? null
        : t("login.oauthFailed");
      if (message) {
        const code = error instanceof ApiRequestError ? error.code : "oauth_failed";
        setCloudOAuthError({ message, diagnosticCode: code || "oauth_failed" });
      }
    } finally {
      setCloudOAuthProvider((current) => (current === provider ? null : current));
    }
  };

  const handleCloudOAuthCancel = () => {
    void desktopBridge?.cancelCloudOAuth?.().catch(() => undefined);
    setCloudOAuthProvider(null);
  };

  const handleCloudOAuthReopen = () => {
    void desktopBridge?.reopenCloudOAuth?.().catch(() => undefined);
  };

  const mfaMutation = useMutation({
    mutationFn: async (payload: { code: string } | { recoveryCode: string }) => {
      if (!mfaLogin) throw new Error("No pending sign-in challenge");
      const session = await api.completeMfaLogin({
        challengeToken: mfaLogin.challenge.challengeToken,
        ...payload,
        locale: i18n.resolvedLanguage,
      });
      await cacheDesktopSession(session);
      return session;
    },
    onSuccess: (session) => {
      setMfaLogin(null);
      loginMutation.reset();
      queryClient.clear();
      queryClient.setQueryData(["auth", "session"], session);
    },
    onError: (error) => {
      // A spent or expired challenge cannot be retried: ask for the password again.
      if (error instanceof ApiRequestError && error.code === "mfa_challenge_expired") {
        setMfaLogin(null);
        loginMutation.reset();
        mfaMutation.reset();
        setMfaExpired(true);
      }
    },
  });

  const completeRebind = async (sessionToken: string | undefined) => {
    const current = queryClient.getQueryData<AuthSession>(["auth", "session"]);
    if (sessionToken && current) {
      await cacheDesktopSession({ ...current, mfaRebindRequired: undefined, sessionToken });
    }
    const session = await getWorkspaceSession();
    // Keep the observed session query (clearing it would detach the observer)
    // and drop everything cached under the restricted session.
    queryClient.removeQueries({
      predicate: ({ queryKey }) => queryKey[0] !== "auth" || queryKey[1] !== "session",
    });
    queryClient.setQueryData(["auth", "session"], session);
  };

  const logoutMutation = useMutation({
    mutationFn: async () => {
      // Stop AI drafts being generated before the session ends, so none is saved afterwards (#652).
      const drafts = await import("@/lib/ai-body-draft-store");
      drafts.cancelAiBodyDraftRuns();
      return api.logout();
    },
    onSuccess: async () => {
      // Unapplied AI drafts hold note text and results; remove this account's drafts on this instance.
      const userId = sessionQuery.data?.user?.id;
      if (userId) {
        const [drafts, mirror, paths] = await Promise.all([
          import("@/lib/ai-body-draft-store"), import("@/lib/local-mirror"), import("@/lib/app-page-path"),
        ]);
        await drafts.discardAiBodyDraftsForSignOut(
          mirror.createLocalDataScope(paths.getPersistentDataScopeOrigin(window.location.origin), userId),
        ).catch(() => undefined);
      }
      resetCloudEntitlementTracker();
      clearPendingCloudBillingReturn();
      queryClient.clear();
      queryClient.setQueryData<AuthSession>(["auth", "session"], {
        authRequired: true,
        authenticated: false,
        demoMode: sessionQuery.data?.demoMode ?? false,
        user: null,
      });
    },
  });

  useEffect(() => {
    const handleUnauthorized = () => {
      const current = queryClient.getQueryData<AuthSession>(["auth", "session"]);
      clearCachedDesktopSession();
      // Keep the observed session query alive so this transition is delivered
      // even when a background request discovers that the session was revoked.
      queryClient.removeQueries({
        predicate: ({ queryKey }) => queryKey[0] !== "auth" || queryKey[1] !== "session",
      });
      queryClient.setQueryData<AuthSession>(["auth", "session"], {
        authRequired: current?.authRequired ?? true,
        authenticated: false,
        demoMode: current?.demoMode ?? false,
        user: null,
      });
    };

    window.addEventListener("edgeever:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("edgeever:unauthorized", handleUnauthorized);
  }, [queryClient]);

  if (sessionQuery.isLoading) {
    return desktopBridge?.isAvailable
      ? <AuthLoadingScreen title={t("login.desktopStarting")} detail={t("login.desktopStartingDescription")} />
      : <AuthLoadingScreen />;
  }

  const session = sessionQuery.data;
  const problem = loginMutation.error && !getMfaChallenge(loginMutation.error)
    ? classifyLoginError(loginMutation.error, "login")
    : sessionQuery.error
      ? classifyLoginError(sessionQuery.error, "session")
      : null;
  const loginError = problem
    ? {
        message: t(getLoginProblemMessageKey(problem), "status" in problem ? { status: problem.status } : undefined),
        diagnosticCode: problem.diagnosticCode,
        rayId: problem.rayId,
      }
    : mfaExpired
      ? { message: t("twoFactor.loginExpired"), diagnosticCode: "mfa_challenge_expired" }
      : null;

  if (desktopBridge?.isAvailable && !desktopScopeReady) {
    if (desktopScopeError) {
      return (
        <main className="flex h-[100dvh] items-center justify-center bg-slate-50 px-4 text-slate-900">
          <div className="edgeever-mac-floating-drag-strip" aria-hidden="true" />
          <section className="w-full max-w-md rounded-xl border border-rose-200 bg-card p-6 shadow-sm">
            <p className="text-sm leading-6 text-rose-800">{t("login.desktopScopeUnavailable")}</p>
            <Button className="mt-4" variant="outline" onClick={() => setDesktopScopeAttempt((value) => value + 1)}>
              {t("login.desktopScopeRetry")}
            </Button>
          </section>
        </main>
      );
    }
    return <AuthLoadingScreen title={t("login.desktopPreparingData")} detail={t("login.desktopPreparingDataDescription")} />;
  }

  if (!session?.authenticated) {
    return (
      <Suspense fallback={<AuthLoadingScreen />}>
        <LoginScreen
          error={cloudOAuthError ?? loginError}
          instanceUrl={desktopBridge?.isAvailable ? configuredDesktopApiBaseUrl : undefined}
          isSubmitting={loginMutation.isPending}
          onSubmit={(payload) => loginMutation.mutate(payload)}
          onCloudOAuth={desktopBridge?.isAvailable && desktopBridge.startCloudOAuth ? handleCloudOAuthStart : undefined}
          cloudOAuthProvider={cloudOAuthProvider}
          onCloudOAuthReopen={desktopBridge?.reopenCloudOAuth ? handleCloudOAuthReopen : undefined}
          onCloudOAuthCancel={desktopBridge?.cancelCloudOAuth ? handleCloudOAuthCancel : undefined}
          mfa={mfaLogin ? {
            username: mfaLogin.username,
            isSubmitting: mfaMutation.isPending,
            error: mfaMutation.error && !(mfaMutation.error instanceof ApiRequestError && mfaMutation.error.code === "mfa_challenge_expired")
              ? (mfaMutation.error instanceof ApiRequestError && mfaMutation.error.status === 401
                ? t(mfaMutation.error.code === "invalid_recovery_code" ? "twoFactor.errorInvalidRecoveryCode" : "twoFactor.errorInvalidCode")
                : t(twoFactorErrorKey(mfaMutation.error)))
              : null,
            onSubmit: (payload) => mfaMutation.mutate(payload),
            onBack: () => {
              setMfaLogin(null);
              loginMutation.reset();
              mfaMutation.reset();
            },
          } : null}
        />
      </Suspense>
    );
  }

  if (session.mfaRebindRequired) {
    return (
      <Suspense fallback={<AuthLoadingScreen />}>
        <TotpRebindScreen
          isLoggingOut={logoutMutation.isPending}
          onLogout={() => logoutMutation.mutate()}
          onComplete={completeRebind}
        />
      </Suspense>
    );
  }

  return (
    <>
      {logoutMutation.isError && (
        <div role="alert" className="fixed inset-x-4 top-4 z-50 rounded-lg border border-rose-200 bg-card p-4 text-sm text-rose-800 shadow-lg">
          {t("session.logoutFailed")}
        </div>
      )}
      <Suspense fallback={<AuthLoadingScreen />}>
        {oauthAuthorize ? (
          <OAuthAuthorizePage user={session.user} />
        ) : siteManagement ? <NotebookSiteManagementPage /> : <WorkspaceApp
          key={JSON.stringify([getConfiguredDesktopApiBaseUrl(), session.user?.id])}
          authRequired={session.authRequired}
          demoMode={session.demoMode}
          allowExternalObjectStorage={session.allowExternalObjectStorage ?? true}
          cloud={session.cloud ?? null}
          cloudReadOnly={session.readOnly === true}
          isLoggingOut={logoutMutation.isPending}
          user={session.user}
          onLogout={() => logoutMutation.mutate()}
        />}
      </Suspense>
    </>
  );
};

export const App = () => {
  const [noteWindowMemoId] = useState(() => getNoteWindowMemoId());
  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    const baseUrl = getConfiguredDesktopApiBaseUrl();
    // The main window owns the instance; a note window only edits its note.
    if (bridge?.isAvailable && baseUrl && !noteWindowMemoId) void bridge.setApiBaseUrl(baseUrl);
  }, [noteWindowMemoId]);

  if (noteWindowMemoId) {
    return (
      <TooltipProvider delayDuration={0} skipDelayDuration={0}>
        <Suspense fallback={<AuthLoadingScreen />}>
          <NoteWindowApp memoId={noteWindowMemoId} />
        </Suspense>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <Routes>
        <Route path="/share/notebook/:token/:memoId?" element={<Suspense fallback={<AuthLoadingScreen />}><PublicNotebookSharePage /></Suspense>} />
        <Route path="/s/:slug/:memoId?" element={<Suspense fallback={<AuthLoadingScreen />}><PublicNotebookSharePage /></Suspense>} />
          <Route path="/share/note/:token/raw" element={<Suspense fallback={<AuthLoadingScreen />}><PublicSharePage rawContent /></Suspense>} />
          <Route path="/share/note/:token" element={<Suspense fallback={<AuthLoadingScreen />}><PublicSharePage /></Suspense>} />
          <Route path="/share/:token/raw" element={<Suspense fallback={<AuthLoadingScreen />}><PublicSharePage rawContent /></Suspense>} />
        <Route path="/share/:token" element={<Suspense fallback={<AuthLoadingScreen />}><PublicSharePage /></Suspense>} />
        <Route path="/form/:token" element={<Suspense fallback={<AuthLoadingScreen />}><PublicTableFormPage /></Suspense>} />
        <Route path={EVERNOTE_MIGRATION_PATH} element={<EvernoteMigrationRoute />} />
        <Route path="/" element={<AuthenticatedWorkspace />} />
        <Route path="/notes/:memoId" element={<AuthenticatedWorkspace />} />
        <Route path="/settings" element={<AuthenticatedWorkspace />} />
        <Route path="/oauth/authorize" element={<AuthenticatedWorkspace oauthAuthorize />} />
        <Route path="/notebooks/:notebookId/site" element={<AuthenticatedWorkspace siteManagement />} />
        <Route path="/plugins" element={<AuthenticatedWorkspace />} />
        <Route path="/plugins/:pluginId" element={<AuthenticatedWorkspace />} />
        <Route path="/templates" element={<AuthenticatedWorkspace />} />
        <Route path="/ai-prompts" element={<AuthenticatedWorkspace />} />
        <Route path="/execution-center" element={<AuthenticatedWorkspace />} />
        <Route path="/assets" element={<AuthenticatedWorkspace />} />
        <Route path="/tags" element={<AuthenticatedWorkspace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </TooltipProvider>
  );
};
