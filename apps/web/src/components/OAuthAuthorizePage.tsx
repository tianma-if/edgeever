import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { AlertCircle, Check, ExternalLink, ShieldCheck } from "lucide-react";
import type { AuthUser, TokenNotebookAccess, TokenNotebookAccessLevel } from "@edgeever/shared";
import { ApiRequestError } from "@edgeever/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AccessLevelPicker, NotebookGrantEditor } from "@/components/settings/McpConfigCard";
import {
  ALL_TOKEN_SCOPES,
  draftToNotebookAccess,
  getStoredTokenAccessLevel,
  getTokenScopesForAccessLevel,
  type NotebookGrantDraft,
  type TokenAccessLevel,
} from "@/components/settings/settings-utils";
import { api } from "@/lib/api";

interface OAuthAuthorizePageProps {
  user: AuthUser | null;
}

export const OAuthAuthorizePage = ({ user }: OAuthAuthorizePageProps) => {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();

  const clientId = searchParams.get("client_id")?.trim() ?? "";
  const redirectUri = searchParams.get("redirect_uri")?.trim() ?? "";
  const responseType = searchParams.get("response_type")?.trim() ?? "";
  const codeChallenge = searchParams.get("code_challenge")?.trim() ?? "";
  const codeChallengeMethod = searchParams.get("code_challenge_method")?.trim() ?? "";
  const state = searchParams.get("state") ?? "";
  const scope = searchParams.get("scope")?.trim() ?? "";
  const resource = searchParams.get("resource")?.trim() ?? "";

  const paramsValid = Boolean(
    clientId
    && redirectUri
    && responseType === "code"
    && codeChallenge
    && codeChallengeMethod === "S256",
  );

  const metadataQuery = useQuery({
    queryKey: [
      "mcp-oauth-client-metadata",
      clientId,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      resource,
      scope,
    ],
    queryFn: () =>
      api.getMcpOAuthClientMetadata({
        clientId,
        redirectUri,
        codeChallenge,
        codeChallengeMethod,
        resource: resource || null,
        scope: scope || null,
      }),
    enabled: paramsValid,
    retry: false,
  });

  const notebooksQuery = useQuery({
    queryKey: ["notebooks"],
    queryFn: () => api.listNotebooks(),
    enabled: paramsValid,
  });

  const notebooks = notebooksQuery.data?.notebooks ?? [];

  const [accessLevel, setAccessLevel] = useState<TokenAccessLevel>("full");
  const [initializedDefaults, setInitializedDefaults] = useState(false);
  const [grantDraft, setGrantDraft] = useState<NotebookGrantDraft>(() => ({
    mode: "selected",
    grantedIds: [],
    level: "read",
  }));
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    setInitializedDefaults(false);
  }, [clientId, redirectUri, codeChallenge, scope]);

  useEffect(() => {
    if (!metadataQuery.data || initializedDefaults) return;
    const defaultLevel = getStoredTokenAccessLevel(
      metadataQuery.data.defaultGrantedScopes,
      ALL_TOKEN_SCOPES,
    );
    setAccessLevel(defaultLevel === "read-only" ? "read-only" : "full");
    setInitializedDefaults(true);
  }, [initializedDefaults, metadataQuery.data]);

  const notebookAccess: TokenNotebookAccess[] | null | undefined = useMemo(
    () => (accessLevel === "custom" ? draftToNotebookAccess(grantDraft) : null),
    [accessLevel, grantDraft],
  );
  const canApprove = accessLevel !== "custom" || notebookAccess !== undefined;

  const authorizeMutation = useMutation({
    mutationFn: api.submitMcpOAuthAuthorize,
    onSuccess: ({ redirectUrl }) => {
      setRedirecting(true);
      window.location.assign(redirectUrl);
    },
  });

  const handleDecision = (decision: "approve" | "deny") => {
    if (!metadataQuery.data || authorizeMutation.isPending || redirecting) return;
    const grantedScopes = getTokenScopesForAccessLevel(accessLevel, ALL_TOKEN_SCOPES);
    const notebookAccessLevel: TokenNotebookAccessLevel =
      accessLevel === "custom" ? grantDraft.level : accessLevel === "read-only" ? "read" : "write";

    authorizeMutation.mutate({
      clientId: metadataQuery.data.clientId,
      redirectUri: metadataQuery.data.redirectUri,
      state,
      codeChallenge,
      codeChallengeMethod: "S256",
      resource: resource || null,
      scope: scope || null,
      decision,
      ...(decision === "approve"
        ? {
            scopes: grantedScopes,
            notebookAccess,
            notebookAccessLevel,
          }
        : {}),
    });
  };

  const clientHost = useMemo(() => {
    if (!clientId) return "";
    try {
      return new URL(clientId).hostname;
    } catch {
      return clientId;
    }
  }, [clientId]);

  const errorMessage = useMemo(() => {
    const err = authorizeMutation.error ?? metadataQuery.error;
    if (!err) return null;
    if (err instanceof ApiRequestError && err.message) return err.message;
    if (err instanceof Error && err.message) return err.message;
    return t("mcp.oauthAuthorize.errorGeneric");
  }, [authorizeMutation.error, metadataQuery.error, t]);

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-4 py-8 text-slate-900">
      <div className="w-full max-w-xl">
        <Card className="border-slate-200 bg-card shadow-sm">
          <CardHeader className="gap-2 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <CardTitle className="text-base font-semibold text-slate-950">
                  {t("mcp.oauthAuthorize.title")}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  {metadataQuery.data
                    ? t("mcp.oauthAuthorize.subtitle", { name: metadataQuery.data.clientName })
                    : t("mcp.description")}
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="grid gap-4 pt-5">
            {!paramsValid ? (
              <div className="grid gap-3">
                <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div className="grid gap-1">
                    <span className="font-medium">{t("mcp.oauthAuthorize.invalidTitle")}</span>
                    <span>{t("mcp.oauthAuthorize.invalidParams")}</span>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button asChild variant="outline" size="sm">
                    <Link to="/">{t("mcp.oauthAuthorize.returnToWorkspace")}</Link>
                  </Button>
                </div>
              </div>
            ) : metadataQuery.isLoading ? (
              <div className="rounded-lg border border-slate-200/80 bg-slate-50 p-4 text-xs text-slate-600">
                {t("mcp.oauthAuthorize.verifying")}
              </div>
            ) : metadataQuery.isError || !metadataQuery.data ? (
              <div className="grid gap-3">
                <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div className="grid gap-1">
                    <span className="font-medium">{t("mcp.oauthAuthorize.invalidTitle")}</span>
                    <span>{errorMessage ?? t("mcp.oauthAuthorize.errorGeneric")}</span>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button asChild variant="outline" size="sm">
                    <Link to="/">{t("mcp.oauthAuthorize.returnToWorkspace")}</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <dl className="grid gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500">{t("mcp.oauthAuthorize.accountLabel")}</dt>
                    <dd className="font-medium text-slate-900">
                      {user?.displayName || user?.username || "Owner"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500">{t("mcp.oauthAuthorize.clientIdLabel")}</dt>
                    <dd className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-slate-800">
                      <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-sans text-slate-700">
                        {clientHost}
                      </span>
                      {metadataQuery.data.clientUri ? (
                        <a
                          href={metadataQuery.data.clientUri}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 truncate text-slate-700 underline underline-offset-2 hover:text-slate-950"
                        >
                          <span className="truncate">{metadataQuery.data.clientName}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="truncate">{metadataQuery.data.clientName}</span>
                      )}
                    </dd>
                  </div>
                  <div className="grid gap-0.5 pt-1">
                    <dt className="text-slate-500">{t("mcp.oauthAuthorize.redirectUriLabel")}</dt>
                    <dd className="break-all font-mono text-[11px] text-slate-700">
                      {metadataQuery.data.redirectUri}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <dt className="text-slate-500">{t("mcp.oauthAuthorize.requestedScopeLabel")}</dt>
                    <dd className="font-mono text-[11px] text-slate-700">
                      {metadataQuery.data.requestedScopes.length > 0
                        ? metadataQuery.data.requestedScopes.join(" ")
                        : t("mcp.oauthAuthorize.requestedScopeNone")}
                    </dd>
                  </div>
                </dl>

                <div className="grid gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-800">
                      {t("mcp.oauthAuthorize.permissionsTitle")}
                    </span>
                    <AccessLevelPicker
                      name="oauth-consent-access-level"
                      value={accessLevel}
                      onChange={setAccessLevel}
                    />
                  </div>
                  {accessLevel === "custom" ? (
                    <div className="border-t border-slate-200/70 pt-3">
                      <NotebookGrantEditor
                        notebooks={notebooks}
                        draft={grantDraft}
                        onChange={setGrantDraft}
                        idPrefix="oauth-consent"
                      />
                    </div>
                  ) : null}
                </div>

                {authorizeMutation.isError && errorMessage ? (
                  <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900">
                    {errorMessage}
                  </div>
                ) : null}

                {redirecting ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-center text-xs text-slate-600">
                    {t("mcp.oauthAuthorize.redirecting")}
                  </div>
                ) : (
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={authorizeMutation.isPending}
                      onClick={() => handleDecision("deny")}
                    >
                      {t("mcp.oauthAuthorize.deny")}
                    </Button>
                    <Button
                      type="button"
                      variant="solid"
                      disabled={authorizeMutation.isPending || !canApprove}
                      onClick={() => handleDecision("approve")}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t("mcp.oauthAuthorize.approve")}
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
};
