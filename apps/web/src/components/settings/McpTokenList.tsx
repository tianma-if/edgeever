import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Copy, ExternalLink, Pencil, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import type { ApiToken, Notebook } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { handleCloudBillingLinkClick } from "@/lib/cloud-billing-handoff";
import type { resolveBillingLink } from "@/lib/cloud-tier";
import { cn, formatDateTime } from "@/lib/utils";
import {
  buildMcpRemoteConfig,
  copyTextToClipboard,
  describeNotebookAccess,
  getMcpRemoteServerUrl,
  getStoredTokenAccessLevel,
  getTokenScopeLabel,
} from "./settings-utils";

export const McpExampleDialog = () => {
  const { t } = useTranslation();
  const serverUrl = getMcpRemoteServerUrl();
  const [copied, setCopied] = useState(false);
  const remoteExample = JSON.stringify(
    {
      mcpServers: {
        edgeever: {
          url: serverUrl,
          headers: {
            Authorization: t("mcp.bearerPlaceholder"),
          },
        },
      },
    },
    null,
    2,
  );

  const handleCopy = async () => {
    if (!(await copyTextToClipboard(remoteExample))) {
      return;
    }

    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="h-7 bg-card px-2.5 text-xs" type="button">
          {t("mcp.example")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl gap-3 p-4 sm:p-5">
        <DialogHeader>
          <DialogTitle>{t("mcp.exampleTitle")}</DialogTitle>
        </DialogHeader>
        <pre className="max-h-[55vh] overflow-auto rounded-md border border-slate-100 bg-slate-950 p-3 text-left text-xs leading-5 text-slate-100 sm:text-xs">
          <code>{remoteExample}</code>
        </pre>
        <div className="flex justify-end">
          <Button
            size="md"
            variant="solid"
            type="button"
            onClick={() => void handleCopy()}
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? t("common.copied") : t("mcp.copyExample")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const McpFeedbackBanner = ({
  tone,
  message,
  billingLink,
  showUpgradeLink = false,
  onRetry,
  className,
  dataAttr,
}: {
  tone: "error" | "notice";
  message: string;
  billingLink?: ReturnType<typeof resolveBillingLink>;
  showUpgradeLink?: boolean;
  onRetry?: () => void;
  className?: string;
  dataAttr?: "create-error" | "tokens-error" | "oauth-error";
}) => {
  const { t } = useTranslation();
  const isError = tone === "error";

  return (
    <div
      role={isError ? "alert" : "status"}
      data-mcp-create-error={dataAttr === "create-error" ? "true" : undefined}
      data-mcp-tokens-error={dataAttr === "tokens-error" ? "true" : undefined}
      data-mcp-oauth-error={dataAttr === "oauth-error" ? "true" : undefined}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs leading-5",
        isError
          ? "border-rose-200/90 bg-rose-50/80 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/35 dark:text-rose-200"
          : "border-slate-200 bg-card text-slate-600",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <AlertCircle className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", !isError && "text-slate-500")} />
        <span className="break-words">{message}</span>
      </div>
      {(showUpgradeLink && billingLink) || onRetry ? (
        <div className="flex shrink-0 items-center gap-2">
          {showUpgradeLink && billingLink ? (
            <a
              href={billingLink.href}
              target={billingLink.openInNewTab ? "_blank" : undefined}
              rel={billingLink.openInNewTab ? "noopener noreferrer" : undefined}
              onClick={(event) => handleCloudBillingLinkClick(event, billingLink)}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-[#2a3037] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[#363c44] dark:bg-[#e8eaed] dark:text-[#141619] dark:hover:bg-white"
            >
              <span>{t("mcp.upgradePlanCta")}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {onRetry ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 bg-card px-2.5 text-xs"
              type="button"
              onClick={onRetry}
            >
              {t("mcp.retry")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export interface TokenListProps {
  tokens: ApiToken[];
  availableScopes: string[];
  notebooksById: ReadonlyMap<string, Notebook>;
  newlyCreatedTokenId: string | null;
  rotatedTokenId: string | null;
  newlyCreatedTokens: Record<string, string>;
  isLoading: boolean;
  isDeleting: boolean;
  isRotating: boolean;
  onDelete: (token: ApiToken) => void;
  onEdit: (token: ApiToken) => void;
  onRotate: (token: ApiToken) => void;
}

const isTokenExpired = (token: ApiToken) => {
  if (!token.expiresAt) {
    return false;
  }

  const expiresAt = new Date(token.expiresAt).getTime();
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
};

export const TokenList = ({
  tokens,
  availableScopes,
  notebooksById,
  newlyCreatedTokenId,
  rotatedTokenId,
  newlyCreatedTokens,
  isLoading,
  isDeleting,
  isRotating,
  onDelete,
  onEdit,
  onRotate,
}: TokenListProps) => {
  const { t } = useTranslation();
  const [copiedAction, setCopiedAction] = useState<{ token: ApiToken; action: "token" | "config"; stamp: number } | null>(null);

  const handleCopy = async (token: ApiToken, copyableToken: string | null, action: "token" | "config") => {
    if (!copyableToken) {
      return;
    }

    const value = action === "token" ? copyableToken : buildMcpRemoteConfig(copyableToken);
    if (!(await copyTextToClipboard(value))) {
      return;
    }

    const stamp = Date.now();
    setCopiedAction({ token, action, stamp });
    window.setTimeout(() => {
      setCopiedAction((current) => (current?.stamp === stamp ? null : current));
    }, 1600);
  };

  if (isLoading) {
    return (
      <p className="py-4 text-center text-xs text-slate-400">{t("mcp.loadingTokens")}</p>
    );
  }

  if (tokens.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
        {t("mcp.emptyTokens")}
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 divide-y divide-slate-100 bg-card">
      {tokens.map((token) => {
        const copyableToken = token.token ?? newlyCreatedTokens[token.id] ?? null;
        const rotateDisabled = token.isRevoked || isTokenExpired(token);
        const accessLevel = getStoredTokenAccessLevel(token.scopes, availableScopes, token.notebookAccess);
        const accessLabel = accessLevel === "legacy-custom"
          ? t("mcp.accessLevels.legacy-custom.label")
          : t(`mcp.accessLevels.${accessLevel}.label`);
        const grantSummary = describeNotebookAccess(token.notebookAccess, notebooksById);

        return (
          <div
            key={token.id}
            className={cn(
              "flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between transition-colors sm:p-4",
              token.isRevoked ? "bg-slate-50/50 opacity-60" : "hover:bg-slate-50/40",
              token.id === newlyCreatedTokenId && "edgeever-token-created",
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-xs font-normal text-slate-900">{token.name}</span>
                {accessLevel === "legacy-custom" ? (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          className="cursor-help rounded-md border border-slate-200/80 bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
                          tabIndex={0}
                        >
                          {accessLabel}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="text-xs">
                        {token.scopes.map((scope) => getTokenScopeLabel(scope, t)).join(", ")}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ) : (
                  <span
                    className={cn(
                      "rounded-md px-2 py-0.5 text-xs font-normal",
                      accessLevel === "full"
                        ? "border border-slate-200 bg-slate-100 text-slate-700"
                        : "border border-slate-200/80 bg-slate-100 text-slate-600",
                    )}
                  >
                    {accessLabel}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>
                  {token.lastUsedAt ? t("mcp.lastUsedAt", { time: formatDateTime(token.lastUsedAt) }) : t("mcp.neverUsed")}
                </span>
                {grantSummary.length > 0 ? (
                  <span className="text-slate-500">· {t("mcp.notebookAccessSummary", { notebooks: grantSummary.join("、") })}</span>
                ) : null}
                {token.notebookAccess && token.notebookAccess.length > 0 ? (
                  <span className="text-slate-500">· {t("mcp.notebookAccessLevelSummary", { access: t(`mcp.notebookAccessLevel.${token.notebookAccessLevel}.label`) })}</span>
                ) : null}
                {!copyableToken ? (
                  <span className="text-amber-600">· {t("mcp.legacyTokenHint")}</span>
                ) : null}
                {token.id === rotatedTokenId ? (
                  <span role="status" className="text-slate-700">· {t("mcp.rotateTokenSuccess")}</span>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 border-slate-200 bg-card px-2.5 text-xs font-normal text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                      aria-label={copyableToken ? t("mcp.copyToken") : t("mcp.legacyTokenCannotCopy")}
                      disabled={token.isRevoked || !copyableToken}
                      onClick={() => void handleCopy(token, copyableToken, "token")}
                    >
                      {copiedAction?.token === token && copiedAction.action === "token" ? (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5 text-slate-700" />
                          <span className="font-medium text-slate-900">{t("common.copied")}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-slate-500" />
                          <span>{t("mcp.copyToken")}</span>
                        </>
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{copyableToken ? t("mcp.copyToken") : t("mcp.legacyTokenCannotCopy")}</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 border-slate-200 bg-card px-2.5 text-xs font-normal text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                      aria-label={copyableToken ? t("mcp.copyConfig") : t("mcp.legacyConfigCannotCopy")}
                      disabled={token.isRevoked || !copyableToken}
                      onClick={() => void handleCopy(token, copyableToken, "config")}
                    >
                      {copiedAction?.token === token && copiedAction.action === "config" ? (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5 text-slate-700" />
                          <span className="font-medium text-slate-900">{t("common.copied")}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-slate-500" />
                          <span>{t("mcp.copyConfig")}</span>
                        </>
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{copyableToken ? t("mcp.copyConfig") : t("mcp.legacyConfigCannotCopy")}</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      aria-label={t("mcp.editToken")}
                      disabled={token.isRevoked}
                      onClick={() => onEdit(token)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t("mcp.editToken")}</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      aria-label={rotateDisabled ? t("mcp.rotateTokenDisabled") : t("mcp.rotateToken")}
                      disabled={isRotating || rotateDisabled}
                      onClick={() => onRotate(token)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {rotateDisabled ? t("mcp.rotateTokenDisabled") : t("mcp.rotateToken")}
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={t("mcp.deleteToken")}
                      disabled={isDeleting}
                      onClick={() => onDelete(token)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t("mcp.deleteToken")}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          </div>
        );
      })}
    </div>
  );
};
