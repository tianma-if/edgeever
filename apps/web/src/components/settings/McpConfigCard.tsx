import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Copy, KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import type { ApiToken, McpOAuthGrant, Notebook, TokenNotebookAccess, TokenNotebookAccessLevel } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  SETTINGS_CARD_DESCRIPTION_CLASSNAME,
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
} from "./settings-ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { cn, formatDateTime } from "@/lib/utils";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import {
  ALL_TOKEN_SCOPES,
  buildMcpRemoteConfig,
  buildNotebookTreeRows,
  copyTextToClipboard,
  createDefaultTokenName,
  DEFAULT_TOKEN_ACCESS_LEVEL,
  describeNotebookAccess,
  draftToNotebookAccess,
  getMcpRemoteServerUrl,
  getStoredTokenAccessLevel,
  getTokenScopesForAccessLevel,
  getTokenScopeLabel,
  notebookAccessToDraft,
  notebookGrantChanges,
  type NotebookGrantDraft,
  type TokenAccessLevel,
} from "./settings-utils";

const McpExampleDialog = () => {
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
    2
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

interface AccessLevelPickerProps {
  value: TokenAccessLevel;
  onChange: (accessLevel: TokenAccessLevel) => void;
}

export const AccessLevelPicker = ({ value, onChange, name = "token-access-level" }: AccessLevelPickerProps & { name?: string }) => {
  const { t } = useTranslation();
  const options: TokenAccessLevel[] = ["full", "read-only", "custom"];

  return (
    <TooltipProvider>
      <div
        role="radiogroup"
        aria-label={t("mcp.accessLevelTitle")}
        className="inline-flex h-9 shrink-0 items-center rounded-md bg-slate-200/70 p-0.5"
      >
        {options.map((option) => {
          const checked = value === option;
          const inputId = `${name}-${option}`;

          return (
            <Tooltip key={option}>
              <TooltipTrigger asChild>
                <label
                  htmlFor={inputId}
                  className={cn(
                    "flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-normal transition-all focus-within:ring-2 focus-within:ring-slate-900/15",
                    checked
                      ? "bg-card text-slate-950 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <input
                    id={inputId}
                    className="sr-only"
                    type="radio"
                    name={name}
                    value={option}
                    checked={checked}
                    onChange={() => onChange(option)}
                  />
                  <span
                    aria-hidden="true"
                    className={cn("h-1.5 w-1.5 rounded-full", checked ? "bg-slate-950" : "bg-slate-400")}
                  />
                  {t(`mcp.accessLevels.${option}.label`)}
                </label>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-72 leading-4 text-xs">
                {t(`mcp.accessLevels.${option}.description`)}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
};

interface NotebookGrantEditorProps {
  notebooks: Notebook[];
  draft: NotebookGrantDraft;
  onChange: (draft: NotebookGrantDraft) => void;
  idPrefix: string;
}

export const NotebookGrantEditor = ({ notebooks, draft, onChange, idPrefix }: NotebookGrantEditorProps) => {
  const { t } = useTranslation();
  const treeRows = useMemo(() => buildNotebookTreeRows(notebooks), [notebooks]);
  const granted = new Set(draft.grantedIds);

  const toggleNotebook = (notebookId: string, checked: boolean) => {
    const next = new Set(granted);
    if (checked) {
      next.add(notebookId);
    } else {
      next.delete(notebookId);
    }
    onChange({ ...draft, grantedIds: [...next] });
  };

  const setAll = (checked: boolean) => {
    onChange({
      ...draft,
      grantedIds: checked ? treeRows.map(({ notebook }) => notebook.id) : [],
    });
  };

  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-slate-500">
          {t("mcp.notebookAccessHint", { count: draft.grantedIds.length })}
        </p>
        <span className="flex-1" />
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" type="button" onClick={() => setAll(true)}>
                {t("mcp.notebookBulkSelect")}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-72 leading-4 text-xs">{t("mcp.notebookBulkSelectDescription")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" type="button" onClick={() => setAll(false)}>
                {t("mcp.notebookBulkClear")}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-72 leading-4 text-xs">{t("mcp.notebookBulkClearDescription")}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-card">
        {treeRows.map(({ notebook, depth }) => {
          const checked = granted.has(notebook.id);
          // A child is covered when an ancestor is on the whitelist.
          let inherited = false;
          let cursor = notebook.parentId;
          while (cursor) {
            if (granted.has(cursor)) { inherited = true; break; }
            const parent = notebooks.find((candidate) => candidate.id === cursor);
            cursor = parent?.parentId ?? null;
          }
          return (
            <div
              key={notebook.id}
              className="flex items-center justify-between gap-3 px-3 py-2"
              style={{ paddingLeft: `${0.75 + depth * 1.25}rem` }}
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900"
                  checked={checked || inherited}
                  disabled={inherited}
                  onChange={(event) => toggleNotebook(notebook.id, event.target.checked)}
                />
                <span className="min-w-0 flex-1 truncate text-xs text-slate-800">{notebook.name}</span>
                {inherited ? (
                  <span className="shrink-0 text-xs text-slate-400">{t("mcp.notebookInherited")}</span>
                ) : null}
              </label>
            </div>
          );
        })}
        {treeRows.length === 0 ? (
          <p className="p-4 text-center text-xs text-slate-400">{t("mcp.notebookAccessEmpty")}</p>
        ) : null}
      </div>

      <div className="grid gap-1.5">
        <span className="text-xs font-normal text-slate-600">{t("mcp.notebookAccessLevelTitle")}</span>
        <TooltipProvider>
          <div
            role="radiogroup"
            aria-label={t("mcp.notebookAccessLevelTitle")}
            className="inline-flex h-9 shrink-0 items-center rounded-md bg-slate-200/70 p-0.5 self-start"
          >
            {(["read", "write"] as const).map((option) => {
              const checked = draft.level === option;
              const inputId = `${idPrefix}-notebook-level-${option}`;
              return (
                <Tooltip key={option}>
                  <TooltipTrigger asChild>
                    <label
                      htmlFor={inputId}
                      className={cn(
                        "flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-normal transition-all focus-within:ring-2 focus-within:ring-slate-900/15",
                        checked ? "bg-card text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-900",
                      )}
                    >
                      <input
                        id={inputId}
                        className="sr-only"
                        type="radio"
                        name={`${idPrefix}-notebook-level`}
                        value={option}
                        checked={checked}
                        onChange={() => onChange({ ...draft, mode: "selected", level: option })}
                      />
                      <span
                        aria-hidden="true"
                        className={cn("h-1.5 w-1.5 rounded-full", checked ? "bg-slate-950" : "bg-slate-400")}
                      />
                      {t(`mcp.notebookAccessLevel.${option}.label`)}
                    </label>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-72 leading-4 text-xs">
                    {t(`mcp.notebookAccessLevel.${option}.description`)}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </TooltipProvider>
        <p className="text-xs text-slate-500">{t("mcp.notebookAccessLevelDescription")}</p>
      </div>
    </div>
  );
};

interface TokenListProps {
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

const TokenList = ({ tokens, availableScopes, notebooksById, newlyCreatedTokenId, rotatedTokenId, newlyCreatedTokens, isLoading, isDeleting, isRotating, onDelete, onEdit, onRotate }: TokenListProps) => {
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
                        : "border border-slate-200/80 bg-slate-100 text-slate-600"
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
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="font-medium text-emerald-700">{t("common.copied")}</span>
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
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="font-medium text-emerald-700">{t("common.copied")}</span>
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

interface TokenEditDialogProps {
  token: ApiToken;
  availableScopes: string[];
  notebooks: Notebook[];
  isSaving: boolean;
  onCancel: () => void;
  onSave: (tokenId: string, payload: {
    name: string;
    scopes?: string[];
    /** Omitted = keep stored grants; [] = restrict to nothing; null = remove the restriction. */
    notebookAccess?: TokenNotebookAccess[] | null;
    notebookAccessLevel?: TokenNotebookAccessLevel;
  }) => void;
}

const TokenEditDialog = ({ token, availableScopes, notebooks, isSaving, onCancel, onSave }: TokenEditDialogProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState(token.name);
  const [accessLevel, setAccessLevel] = useState<TokenAccessLevel>(() => {
    const stored = getStoredTokenAccessLevel(token.scopes, availableScopes, token.notebookAccess);
    return stored === "legacy-custom" ? "custom" : stored;
  });
  const [draft, setDraft] = useState<NotebookGrantDraft>(() => {
    const initial = notebookAccessToDraft(token.notebookAccess, token.notebookAccessLevel);
    // Editing always works in whitelist terms; an unrestricted token starts
    // from an empty whitelist so the first checkbox commits to selected.
    return initial.mode === "all" ? { mode: "selected", grantedIds: [], level: initial.level } : initial;
  });
  const notebookAccess = accessLevel === "custom" ? draftToNotebookAccess(draft) : undefined;
  // An empty whitelist is a valid save (zero access).
  const notebookValid = accessLevel !== "custom" || notebookAccess !== undefined;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || !notebookValid) return;

    // Only send what the user actually changed in this dialog, compared
    // against the token snapshot it was opened with. A stale draft must
    // never overwrite a concurrent permission change made elsewhere.
    const payload: {
      name: string;
      scopes?: string[];
      notebookAccess?: TokenNotebookAccess[] | null;
      notebookAccessLevel?: TokenNotebookAccessLevel;
    } = { name: name.trim() };

    if (name.trim() !== token.name) payload.name = name.trim();

    const currentLevel = getStoredTokenAccessLevel(token.scopes, availableScopes, token.notebookAccess);
    const wasRestricted = token.notebookAccess != null;

    if (accessLevel === "custom") {
      // Send only the authorization fields the user actually edited, comparing
      // the unified whitelist semantics (id set + level) rather than raw flags.
      // A name-only visit changes neither, so it omits every grant field and
      // cannot overwrite a concurrent narrowing made in another window.
      const { idsChanged, levelChanged } = notebookGrantChanges(
        token.notebookAccess, token.notebookAccessLevel, draft,
      );
      if (idsChanged) payload.notebookAccess = notebookAccess ?? [];
      if (levelChanged) payload.notebookAccessLevel = draft.level;
      // Switching a read-only token to custom read/write must also widen
      // the global scopes, or every write still 403s.
      if (currentLevel === "read-only") {
        payload.scopes = getTokenScopesForAccessLevel("full", availableScopes);
      }
    } else if (wasRestricted) {
      // Removing the restriction entirely (full/read-only on a restricted
      // token); null is the explicit unrestrict marker.
      payload.notebookAccess = null;
      payload.notebookAccessLevel = undefined;
      if (accessLevel !== currentLevel) {
        payload.scopes = getTokenScopesForAccessLevel(accessLevel, availableScopes);
      }
    } else if (accessLevel !== currentLevel) {
      // Same-family level change on an unrestricted token: only scopes.
      payload.scopes = getTokenScopesForAccessLevel(accessLevel, availableScopes);
    }

    onSave(token.id, payload);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="max-w-lg gap-3 p-4 sm:p-5">
        <DialogHeader>
          <DialogTitle>{t("mcp.editTokenTitle", { name: token.name })}</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={handleSubmit}>
          <Input
            className="h-9 bg-card text-xs"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("mcp.namePlaceholder")}
            aria-label={t("mcp.namePlaceholder")}
          />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">{t("mcp.accessLevelTitle")}</span>
            <AccessLevelPicker value={accessLevel} onChange={setAccessLevel} name="token-edit-access-level" />
          </div>
          <p className="text-xs text-slate-500">{t(`mcp.accessLevels.${accessLevel}.description`)}</p>
          {accessLevel === "custom" ? (
            <NotebookGrantEditor notebooks={notebooks} draft={draft} onChange={setDraft} idPrefix="token-edit" />
          ) : null}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" type="button" onClick={onCancel}>
              {t("common.cancel")}
            </Button>
            <Button
              size="sm"
              variant="solid"
              type="submit"
              disabled={isSaving || !name.trim() || !notebookValid}
            >
              {t("common.save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const McpConfigCard = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState(() => createDefaultTokenName());
  const [accessLevel, setAccessLevel] = useState<TokenAccessLevel>(DEFAULT_TOKEN_ACCESS_LEVEL);
  const [grantDraft, setGrantDraft] = useState<NotebookGrantDraft>(() => ({ mode: "selected", grantedIds: [], level: "read" }));
  const [newlyCreatedTokenId, setNewlyCreatedTokenId] = useState<string | null>(null);
  const [newlyCreatedTokens, setNewlyCreatedTokens] = useState<Record<string, string>>({});
  const [tokenDeleteConfirmation, setTokenDeleteConfirmation] = useState<ApiToken | null>(null);
  const [tokenRotateConfirmation, setTokenRotateConfirmation] = useState<ApiToken | null>(null);
  const [rotatedTokenId, setRotatedTokenId] = useState<string | null>(null);
  const [tokenToEdit, setTokenToEdit] = useState<ApiToken | null>(null);
  const [oauthGrantRevokeConfirmation, setOauthGrantRevokeConfirmation] = useState<McpOAuthGrant | null>(null);

  const tokensQuery = useQuery({
    queryKey: ["api-tokens"],
    queryFn: () => api.listApiTokens(),
  });

  const oauthGrantsQuery = useQuery({
    queryKey: ["mcp-oauth-grants"],
    queryFn: () => api.listMcpOAuthGrants(),
  });

  const notebooksQuery = useQuery({
    queryKey: ["notebooks"],
    queryFn: () => api.listNotebooks(),
  });

  const notebooks = notebooksQuery.data?.notebooks ?? [];
  const notebooksById = useMemo(() => new Map(notebooks.map((notebook) => [notebook.id, notebook])), [notebooks]);

  const availableScopes = tokensQuery.data?.availableScopes ?? ALL_TOKEN_SCOPES;
  const tokens = tokensQuery.data?.apiTokens ?? [];
  const oauthGrants = oauthGrantsQuery.data?.grants ?? [];

  const createMutation = useMutation({
    mutationFn: api.createApiToken,
    onSuccess: async (data) => {
      setNewlyCreatedTokenId(data.apiToken.id);
      setRotatedTokenId(null);
      setNewlyCreatedTokens((current) => ({ ...current, [data.apiToken.id]: data.token }));
      setName(createDefaultTokenName());
      setAccessLevel(DEFAULT_TOKEN_ACCESS_LEVEL);
      setGrantDraft({ mode: "selected", grantedIds: [], level: "read" });
      await queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
    },
  });

  const rotateTokenMutation = useMutation({
    mutationFn: (tokenId: string) => api.rotateApiToken(tokenId),
    onSuccess: async (data) => {
      setNewlyCreatedTokenId(data.apiToken.id);
      setRotatedTokenId(data.apiToken.id);
      setNewlyCreatedTokens((current) => ({ ...current, [data.apiToken.id]: data.token }));
      await queryClient.cancelQueries({ queryKey: ["api-tokens"] });
      queryClient.setQueryData<Awaited<ReturnType<typeof api.listApiTokens>>>(["api-tokens"], (current) =>
        current && ({
          ...current,
          apiTokens: current.apiTokens.map((token) => (token.id === data.apiToken.id ? data.apiToken : token)),
        })
      );
      await queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (input: { tokenId: string; payload: { name: string; scopes?: string[]; notebookAccess?: TokenNotebookAccess[] | null; notebookAccessLevel?: TokenNotebookAccessLevel } }) =>
      api.updateApiToken(input.tokenId, input.payload),
    onSuccess: async () => {
      setTokenToEdit(null);
      await queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
    },
  });

  const deleteTokenMutation = useMutation({
    mutationFn: api.revokeApiToken,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
    },
  });

  const revokeOAuthGrantMutation = useMutation({
    mutationFn: api.revokeMcpOAuthGrant,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mcp-oauth-grants"] });
    },
  });

  // "full"/"read-only" create an unrestricted token (explicit null); "custom"
  // creates a whitelist token. Sending null (not omitting) is what tells the
  // API to leave the token unrestricted — omitting would default to no access.
  const createNotebookAccess = accessLevel === "custom" ? draftToNotebookAccess(grantDraft) : null;
  // A custom token needs a whitelist; an empty whitelist is valid (zero
  // access) and must stay savable.
  const createNotebookValid = accessLevel !== "custom" || createNotebookAccess !== undefined;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const scopes = getTokenScopesForAccessLevel(accessLevel, availableScopes);

    if (!name.trim() || !createNotebookValid) {
      return;
    }

    createMutation.mutate({
      name: name.trim(),
      scopes,
      notebookAccess: createNotebookAccess,
      notebookAccessLevel: accessLevel === "custom" ? grantDraft.level : undefined,
    });
  };

  return (
    <>
      <Card className="w-full min-w-0 overflow-hidden shadow-none">
        <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
                <KeyRound className={SETTINGS_CARD_ICON_CLASSNAME} />
                {t("mcp.title")}
              </CardTitle>
              <CardDescription className={SETTINGS_CARD_DESCRIPTION_CLASSNAME}>{t("mcp.description")}</CardDescription>
            </div>
            <McpExampleDialog />
          </div>
        </CardHeader>
        <CardContent className="grid gap-5 p-4 pt-0 sm:px-5 sm:pb-5">
          <div className="rounded-lg border border-slate-200/70 bg-slate-50/50 p-3 sm:p-3.5">
            <form className="flex flex-col gap-2.5 sm:flex-row sm:items-center" onSubmit={handleSubmit}>
              <Input
                className="h-9 min-w-0 flex-1 bg-card text-xs"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("mcp.namePlaceholder")}
              />
              <div className="flex flex-wrap items-center gap-2">
                <AccessLevelPicker
                  value={accessLevel}
                  onChange={setAccessLevel}
                />
                <Button
                  size="sm"
                  variant="solid"
                  className="h-9 shrink-0 gap-1 px-3.5 text-xs font-normal"
                  type="submit"
                  disabled={createMutation.isPending || !name.trim() || !createNotebookValid}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("mcp.createToken")}
                </Button>
              </div>
            </form>
            {accessLevel === "custom" ? (
              <div className="mt-3 border-t border-slate-200/70 pt-3">
                <NotebookGrantEditor notebooks={notebooks} draft={grantDraft} onChange={setGrantDraft} idPrefix="token-create" />
              </div>
            ) : null}
          </div>

          <section className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-normal text-slate-500">
                  {t("mcp.activeTokens")}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600">
                  {tokens.length}
                </span>
              </div>
            </div>
            <TokenList
              tokens={tokens}
              availableScopes={availableScopes}
              notebooksById={notebooksById}
              newlyCreatedTokenId={newlyCreatedTokenId}
              rotatedTokenId={rotatedTokenId}
              newlyCreatedTokens={newlyCreatedTokens}
              isLoading={tokensQuery.isLoading}
              isDeleting={deleteTokenMutation.isPending}
              isRotating={rotateTokenMutation.isPending}
              onDelete={setTokenDeleteConfirmation}
              onEdit={setTokenToEdit}
              onRotate={(token) => {
                rotateTokenMutation.reset();
                setRotatedTokenId(null);
                setTokenRotateConfirmation(token);
              }}
            />
          </section>

          <section className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-normal text-slate-500">
                  {t("mcp.oauthGrants.title")}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600">
                  {oauthGrants.length}
                </span>
              </div>
            </div>
            {oauthGrantsQuery.isLoading ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                {t("mcp.oauthGrants.loading")}
              </div>
            ) : oauthGrants.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                {t("mcp.oauthGrants.empty")}
              </div>
            ) : (
              <div className="grid gap-2.5">
                {oauthGrants.map((grant) => {
                  const level = getStoredTokenAccessLevel(grant.scopes, availableScopes, grant.notebookAccess);
                  const grantSummary = describeNotebookAccess(grant.notebookAccess, notebooksById);
                  const accessSummary = grant.notebookAccess != null
                    ? (grantSummary.length > 0
                      ? t("mcp.notebookAccessSummary", { notebooks: grantSummary.join("、") })
                      : t("mcp.accessLevels.custom.label"))
                    : t(`mcp.accessLevels.${level}.label`);
                  return (
                    <div
                      key={grant.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-card px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1 grid gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-slate-900">{grant.clientName}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-normal text-slate-600">
                            {accessSummary}
                          </span>
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-500">
                          {t("mcp.oauthGrants.clientIdLabel", { clientId: grant.clientId })}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                          <span>{t("mcp.oauthGrants.createdAtLabel", { time: formatDateTime(grant.createdAt) })}</span>
                          {grant.lastUsedAt ? (
                            <span>{t("mcp.oauthGrants.lastUsedLabel", { time: formatDateTime(grant.lastUsedAt) })}</span>
                          ) : null}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 px-2.5 text-xs text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        type="button"
                        disabled={revokeOAuthGrantMutation.isPending}
                        onClick={() => setOauthGrantRevokeConfirmation(grant)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t("mcp.oauthGrants.revoke")}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </CardContent>
      </Card>

      {tokenRotateConfirmation && (
        <AppConfirmDialog
          title={t("mcp.rotateConfirmTitle", { name: tokenRotateConfirmation.name })}
          description={t("mcp.rotateConfirmDescription")}
          confirmLabel={t("mcp.rotateConfirmLabel")}
          error={rotateTokenMutation.isError ? t("mcp.rotateTokenError") : null}
          isWorking={rotateTokenMutation.isPending}
          tone="danger"
          onCancel={() => {
            rotateTokenMutation.reset();
            setTokenRotateConfirmation(null);
          }}
          onConfirm={() => {
            rotateTokenMutation.mutate(tokenRotateConfirmation.id, {
              onSuccess: () => setTokenRotateConfirmation(null),
            });
          }}
        />
      )}

      {tokenDeleteConfirmation && (
        <AppConfirmDialog
          title={t("mcp.deleteConfirmTitle", { name: tokenDeleteConfirmation.name })}
          description={t("mcp.deleteConfirmDescription")}
          confirmLabel={t("mcp.deleteConfirmLabel")}
          isWorking={deleteTokenMutation.isPending}
          tone="danger"
          onCancel={() => setTokenDeleteConfirmation(null)}
          onConfirm={() => {
            deleteTokenMutation.mutate(tokenDeleteConfirmation.id, {
              onSuccess: () => setTokenDeleteConfirmation(null),
            });
          }}
        />
      )}

      {oauthGrantRevokeConfirmation && (
        <AppConfirmDialog
          title={t("mcp.oauthGrants.revokeConfirmTitle", { name: oauthGrantRevokeConfirmation.clientName })}
          description={t("mcp.oauthGrants.revokeConfirmDescription")}
          confirmLabel={t("mcp.oauthGrants.revokeConfirmLabel")}
          isWorking={revokeOAuthGrantMutation.isPending}
          tone="danger"
          onCancel={() => setOauthGrantRevokeConfirmation(null)}
          onConfirm={() => {
            revokeOAuthGrantMutation.mutate(oauthGrantRevokeConfirmation.id, {
              onSuccess: () => setOauthGrantRevokeConfirmation(null),
            });
          }}
        />
      )}

      {tokenToEdit && (
        <TokenEditDialog
          token={tokenToEdit}
          availableScopes={availableScopes}
          notebooks={notebooks}
          isSaving={updateMutation.isPending}
          onCancel={() => setTokenToEdit(null)}
          onSave={(tokenId, payload) => updateMutation.mutate({ tokenId, payload })}
        />
      )}
    </>
  );
};
