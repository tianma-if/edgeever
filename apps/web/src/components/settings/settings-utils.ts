import type { TFunction } from "i18next";
import type {
  Notebook,
  TokenNotebookAccess,
  TokenNotebookAccessLevel,
  TokenResourceAccessLevel,
} from "@edgeever/shared";
import { getConfiguredDesktopApiBaseUrl } from "@/lib/api";
export { copyTextToClipboard } from "@/lib/clipboard";

export const ALL_TOKEN_SCOPES = [
  "read:notebooks",
  "write:notebooks",
  "read:memos",
  "write:memos",
  "read:resources",
  "write:resources",
  "read:tags",
  "write:tags",
  "ai:generate",
];

// Tokens issued before video-note summaries keep this set. They stay labeled
// full and do not gain ai:generate until the user creates a new token.
export const PREVIOUS_FULL_TOKEN_SCOPES = [
  "read:notebooks",
  "write:notebooks",
  "read:memos",
  "write:memos",
  "read:resources",
  "write:resources",
  "read:tags",
  "write:tags",
];

export type TokenAccessLevel = "full" | "read-only" | "custom";
export type StoredTokenAccessLevel = TokenAccessLevel | "legacy-custom";
export const DEFAULT_TOKEN_ACCESS_LEVEL: TokenAccessLevel = "full";

const padDatePart = (value: number) => String(value).padStart(2, "0");

const createFourDigitSuffix = () => {
  const values = new Uint16Array(1);
  crypto.getRandomValues(values);
  return 1000 + (values[0] % 9000);
};

export const createDefaultTokenName = (
  date: Date = new Date(),
  randomSuffix: number = createFourDigitSuffix(),
) => {
  const timestamp = [
    date.getFullYear(),
    padDatePart(date.getMonth() + 1),
    padDatePart(date.getDate()),
    padDatePart(date.getHours()),
    padDatePart(date.getMinutes()),
    padDatePart(date.getSeconds()),
  ].join("");

  return `Token-${timestamp}-${String(randomSuffix).padStart(4, "0")}`;
};

const sameScopes = (left: string[], right: string[]) => {
  const leftScopes = new Set(left);
  const rightScopes = new Set(right);
  return leftScopes.size === rightScopes.size && [...leftScopes].every((scope) => rightScopes.has(scope));
};

export const getTokenScopesForAccessLevel = (
  accessLevel: TokenAccessLevel,
  availableScopes: string[] = ALL_TOKEN_SCOPES,
) => accessLevel === "read-only"
  ? availableScopes.filter((scope) => scope.startsWith("read:"))
  : [...availableScopes];

export const getStoredTokenAccessLevel = (
  scopes: string[],
  availableScopes: string[] = ALL_TOKEN_SCOPES,
  notebookAccess?: TokenNotebookAccess[] | null,
  resourceAccess?: string[] | null,
): StoredTokenAccessLevel => {
  // A scoped token is always "custom", whatever its global scopes.
  // An empty grant list still means restricted (to nothing), so it counts too.
  if (notebookAccess != null || resourceAccess != null) {
    return "custom";
  }

  if (
    sameScopes(scopes, getTokenScopesForAccessLevel("full", availableScopes))
    || sameScopes(scopes, PREVIOUS_FULL_TOKEN_SCOPES)
  ) {
    return "full";
  }

  if (sameScopes(scopes, getTokenScopesForAccessLevel("read-only", availableScopes))) {
    return "read-only";
  }

  return "legacy-custom";
};

// --- Per-notebook grant editor draft ---------------------------------------

export type NotebookGrantDraft = {
  /** "all" = unrestricted (notebookAccess omitted); "selected" = whitelist. */
  mode: "all" | "selected";
  /** The whitelisted notebook ids. */
  grantedIds: string[];
  /** The single access level applied to the whole whitelist. */
  level: TokenNotebookAccessLevel;
};

export const emptyNotebookGrantDraft = (): NotebookGrantDraft => ({ mode: "all", grantedIds: [], level: "read" });

export const notebookAccessToDraft = (
  notebookAccess: TokenNotebookAccess[] | null | undefined,
  notebookAccessLevel: TokenNotebookAccessLevel | undefined,
): NotebookGrantDraft => {
  // null = unrestricted ("all" mode); an empty array is a restricted token
  // with an empty whitelist, which the editor shows as selected-with-nothing.
  if (notebookAccess == null) {
    return emptyNotebookGrantDraft();
  }
  return {
    mode: "selected",
    grantedIds: notebookAccess.map((entry) => entry.notebookId),
    level: notebookAccessLevel ?? "read",
  };
};

export const draftToNotebookAccess = (
  draft: NotebookGrantDraft,
): TokenNotebookAccess[] | undefined => {
  if (draft.mode !== "selected") {
    return undefined;
  }
  // One level for the whole whitelist: read is always true, write follows
  // the level.
  return draft.grantedIds.map((notebookId) => ({
    notebookId,
    read: true,
    write: draft.level === "write",
  }));
};

/**
 * Which authorization fields a grant draft actually changes relative to the
 * stored token snapshot. Compares the unified whitelist semantics — the set of
 * granted notebook ids plus the single level — NOT the raw per-entry flags.
 *
 * The API permits a level-only PATCH that leaves the stored per-entry flags
 * inconsistent with the level (e.g. `[{read:true,write:false}]` + level=write),
 * while the draft always normalizes flags to its level. Comparing raw flags
 * would report that legitimate state as "changed" and resend a stale whitelist
 * on a name-only edit, restoring permissions another window has since revoked.
 * A name-only edit must therefore yield no changed authorization fields.
 */
export const notebookGrantChanges = (
  storedAccess: TokenNotebookAccess[] | null | undefined,
  storedLevel: TokenNotebookAccessLevel | undefined,
  draft: NotebookGrantDraft,
): { idsChanged: boolean; levelChanged: boolean } => {
  const wasRestricted = storedAccess != null;
  const storedIds = new Set((storedAccess ?? []).map((entry) => entry.notebookId));
  const nextIds = new Set(draft.grantedIds);
  const idsChanged = !wasRestricted
    || storedIds.size !== nextIds.size
    || [...nextIds].some((id) => !storedIds.has(id));
  const levelChanged = draft.level !== (storedLevel ?? "read");
  return { idsChanged, levelChanged };
};

// --- Per-folder attachment grant editor draft ------------------------------

export type ResourceGrantDraft = {
  mode: "all" | "selected";
  grantedIds: string[];
  level: TokenResourceAccessLevel;
};

export const emptyResourceGrantDraft = (): ResourceGrantDraft => ({
  mode: "all",
  grantedIds: [],
  level: "read",
});

export const resourceAccessToDraft = (
  resourceAccess: string[] | null | undefined,
  resourceAccessLevel: TokenResourceAccessLevel | undefined,
): ResourceGrantDraft => {
  if (resourceAccess == null) {
    return emptyResourceGrantDraft();
  }
  return {
    mode: "selected",
    grantedIds: resourceAccess,
    level: resourceAccessLevel ?? "read",
  };
};

export const draftToResourceAccess = (draft: ResourceGrantDraft): string[] | null =>
  draft.mode === "selected" ? draft.grantedIds : null;

export const resourceGrantChanges = (
  storedAccess: string[] | null | undefined,
  storedLevel: TokenResourceAccessLevel | undefined,
  draft: ResourceGrantDraft,
): { idsChanged: boolean; levelChanged: boolean } => {
  const wasRestricted = storedAccess != null;
  const storedIds = new Set(storedAccess ?? []);
  const nextIds = new Set(draft.grantedIds);
  const idsChanged = wasRestricted !== (draft.mode === "selected")
    || (draft.mode === "selected"
      && (storedIds.size !== nextIds.size || [...nextIds].some((id) => !storedIds.has(id))));
  const levelChanged = draft.mode === "selected" && draft.level !== (storedLevel ?? "read");
  return { idsChanged, levelChanged };
};

export const describeResourceAccess = (
  resourceAccess: string[] | null | undefined,
  foldersById: ReadonlyMap<string, string>,
): string[] => {
  if (!resourceAccess || resourceAccess.length === 0) {
    return [];
  }
  return resourceAccess.map((id) => foldersById.get(id) ?? id);
};

/** Flattened notebook tree rows (parent before children) for the grant picker. */
export type NotebookTreeRow = {
  notebook: Notebook;
  depth: number;
};

export const buildNotebookTreeRows = (notebooks: Notebook[]): NotebookTreeRow[] => {
  const byId = new Map(notebooks.map((notebook) => [notebook.id, notebook]));
  const childrenByParent = new Map<string | null, Notebook[]>();
  for (const notebook of notebooks) {
    const parentId = notebook.parentId && byId.has(notebook.parentId) ? notebook.parentId : null;
    const siblings = childrenByParent.get(parentId) ?? [];
    siblings.push(notebook);
    childrenByParent.set(parentId, siblings);
  }

  const rows: NotebookTreeRow[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const notebook of childrenByParent.get(parentId) ?? []) {
      rows.push({ notebook, depth });
      visit(notebook.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
};

/** Human summary of a stored token's whitelist, e.g. "2 notebooks · read". */
export const describeNotebookAccess = (
  notebookAccess: TokenNotebookAccess[] | null | undefined,
  notebooksById: ReadonlyMap<string, Notebook>,
): string[] => {
  if (!notebookAccess || notebookAccess.length === 0) {
    return [];
  }
  return notebookAccess.map((entry) => {
    const name = notebooksById.get(entry.notebookId)?.name ?? entry.notebookId;
    return name;
  });
};

export const getTokenScopeLabel = (scope: string, t: TFunction) => t(`mcp.scopes.${scope}`, { defaultValue: scope });

export const EDGE_EVER_SERVER_URL_PLACEHOLDER = "https://your-edgeever-server";

// MCP clients connect to the EdgeEver server, not to the page that shows the
// settings. In the browser that is the page origin; the desktop renderer runs
// on its own app origin (`edgeever-app://app`), so it uses the configured
// instance URL and shows a placeholder until one is set.
export const getEdgeEverBaseUrl = () => {
  if (typeof window === "undefined") {
    return EDGE_EVER_SERVER_URL_PLACEHOLDER;
  }

  if (window.edgeeverDesktop?.isAvailable) {
    return getConfiguredDesktopApiBaseUrl().replace(/\/+$/, "") || EDGE_EVER_SERVER_URL_PLACEHOLDER;
  }

  return window.location.origin;
};

export const getMcpRemoteServerUrl = () => `${getEdgeEverBaseUrl()}/mcp`;

export const buildMcpRemoteConfig = (token: string) =>
  JSON.stringify(
    {
      mcpServers: {
        edgeever: {
          url: getMcpRemoteServerUrl(),
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );
