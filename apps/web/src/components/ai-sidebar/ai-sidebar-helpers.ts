import type {
  CompanionAction,
  CompanionFailureDiagnostics,
  CompanionTurn,
} from "@edgeever/shared";
import { companionFailureDiagnostics, createMemoLinkHref } from "@edgeever/shared";
import { api, ApiRequestError } from "@/lib/api";
import type { PreparedAiAttachment } from "@/lib/ai-attachments";
import { hashAiDraftSource, type AiDraftEditorApi, type AiDraftSelectionSnapshot } from "@/lib/ai-body-draft-store";
import {
  AI_SIDEBAR_OPEN_KEY,
  AI_SIDEBAR_THREAD_KEY,
  AI_SIDEBAR_WIDTH_KEY,
} from "@/lib/desktop-acp";
import { LocalAgentImageStore } from "@/lib/local-agent-images";
import type { SelectionAiPin, SelectionAiRequest } from "@/lib/selection-ai";
import { cn } from "@/lib/utils";
import type { InfographicSidebarController } from "./InfographicSidebarSession";

export const SIDEBAR_DEFAULT_WIDTH = 380;
export const SIDEBAR_MIN_WIDTH = 320;
export const SIDEBAR_MAX_WIDTH = 560;
export const NARROW_QUERY = "(max-width: 767px)";

export const SIDEBAR_THREAD_CLASS_NAME = cn(
  "gap-3 p-3 text-[13px] leading-[1.6]",
  "[&_[data-streamdown=heading-1]]:mt-3 [&_[data-streamdown=heading-1]]:mb-1 [&_[data-streamdown=heading-1]]:text-[15px] [&_[data-streamdown=heading-1]]:leading-snug",
  "[&_[data-streamdown=heading-2]]:mt-3 [&_[data-streamdown=heading-2]]:mb-1 [&_[data-streamdown=heading-2]]:text-[15px] [&_[data-streamdown=heading-2]]:leading-snug",
  "[&_[data-streamdown=heading-3]]:mt-2.5 [&_[data-streamdown=heading-3]]:mb-1 [&_[data-streamdown=heading-3]]:text-sm [&_[data-streamdown=heading-3]]:leading-snug",
  "[&_[data-streamdown=heading-4]]:mt-2 [&_[data-streamdown=heading-4]]:mb-1 [&_[data-streamdown=heading-4]]:text-[13px]",
  "[&_[data-streamdown=heading-5]]:mt-2 [&_[data-streamdown=heading-5]]:mb-1 [&_[data-streamdown=heading-5]]:text-[13px]",
  "[&_[data-streamdown=heading-6]]:mt-2 [&_[data-streamdown=heading-6]]:mb-1 [&_[data-streamdown=heading-6]]:text-xs",
  "[&_[data-streamdown=list-item]]:py-0.5",
  "[&_[data-streamdown=blockquote]]:my-2",
  "[&_[data-streamdown=inline-code]]:text-[12px]",
  "[&_[data-streamdown=code-block-body]]:text-[12px] [&_[data-streamdown=code-block-body]]:leading-[1.55]",
  "[&_[data-streamdown=code-block-body]_span]:before:text-[12px]",
);

export const SIDEBAR_USER_MESSAGE_CLASS_NAME =
  "whitespace-pre-wrap break-words text-[13px] leading-5 group-[.is-user]:px-3 group-[.is-user]:py-2";

export const SKILLS = [
  { id: "summarize", command: "/summarize" },
  { id: "improve", command: "/improve" },
  { id: "translate", command: "/translate" },
] as const;

export type SkillId = (typeof SKILLS)[number]["id"];

export type PendingAttachment = PreparedAiAttachment & {
  localId: string;
  previewUrl: string | null;
};

export type LocalToolRow = { id: string; name: string; status: string; title?: string };

export type LocalImage = { id: string; mediaType: string; base64: string };

export const EMPTY_IMAGE_BYTES = new Uint8Array();
export const MAX_LOCAL_IMAGES = 8;
export const localAgentImageStore = new LocalAgentImageStore();

export type LocalTurn = {
  id: string;
  threadId: string;
  message: string;
  response: string;
  responseMessageId?: string;
  adapterId?: string;
  reasoning: string;
  tools: LocalToolRow[];
  images: LocalImage[];
  attachments: Array<{ id: string; filename: string; mediaType: string; byteLength: number }>;
  status: "running" | "completed" | "failed" | "cancelled";
  createdAt: string;
};

export type ActiveTurn = {
  id: string;
  kind: "companion" | "acp";
  controller: AbortController;
  requestId?: string;
  started: boolean;
};

export type UploadedCompanionAttachment = {
  id: string;
  filename: string;
  mediaType: string;
  byteLength: number;
  expiresAt: string;
};

export type AiSidebarFocus = {
  memoId?: string;
  notebookId?: string;
  notebookTitle?: string;
  noteTitle?: string;
  selectionMarkdown?: string;
  contentMarkdown?: string;
};

export type AiSidebarProps = AiSidebarFocus & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companionAvailable: boolean;
  selectionPin?: SelectionAiPin | null;
  selectionRequest?: SelectionAiRequest | null;
  onDismissSelectionPin?: () => void;
  onReplaceSelection?: (replacement: string) => boolean;
  /** Lets body commands apply drafts to the open note (#652 PR B); absent in other editors. */
  aiDraftEditor?: AiDraftEditorApi | null;
  localDataScope?: string;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  onOpenCompanionNote?: (id: string, notebookId: string, options?: { search?: string; heading?: string | null }) => void;
  infographic?: InfographicSidebarController | null;
};

export const SELECTION_TURN_STORAGE = "edgeever.aiSidebar.selectionTurns";

export const readSelectionTurnKinds = (): Record<string, "explain" | "translate"> => {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(SELECTION_TURN_STORAGE);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const next: Record<string, "explain" | "translate"> = {};
    for (const [id, kind] of Object.entries(parsed)) {
      if (kind === "explain" || kind === "translate") next[id] = kind;
    }
    return next;
  } catch {
    return {};
  }
};

export const clampSidebarWidth = (value: number) =>
  Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));

export const readStorage = (key: string) => {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const writeStorage = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Preference storage can be unavailable in private mode.
  }
};

export const readAiSidebarOpen = () => readStorage(AI_SIDEBAR_OPEN_KEY) === "true";

export const writeAiSidebarOpen = (open: boolean) => {
  writeStorage(AI_SIDEBAR_OPEN_KEY, open ? "true" : "false");
};

export const readAiSidebarWidth = () => {
  const raw = readStorage(AI_SIDEBAR_WIDTH_KEY);
  if (!raw?.trim()) return SIDEBAR_DEFAULT_WIDTH;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? clampSidebarWidth(parsed) : SIDEBAR_DEFAULT_WIDTH;
};

const THREAD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const readAiSidebarThread = () => {
  const value = readStorage(AI_SIDEBAR_THREAD_KEY);
  return value && THREAD_ID_PATTERN.test(value) ? value : null;
};

export const writeAiSidebarThread = (threadId: string) => {
  writeStorage(AI_SIDEBAR_THREAD_KEY, threadId);
};

export const attachmentServerCode = (code: string | undefined) => (
  code === "companion_attachment_unsupported" || code === "companion_attachment_expired" ? code : null
);

export const isAbortError = (cause: unknown) => cause instanceof DOMException
  ? cause.name === "AbortError"
  : cause instanceof Error && cause.name === "AbortError";

export const noteEditDraft = (action: CompanionAction) => {
  if (action.plan.kind !== "tool" || action.plan.toolName !== "update_memo") return null;
  const after = action.plan.arguments.contentMarkdown;
  const before = action.preview?.baseContentMarkdown;
  if (typeof after !== "string" || typeof before !== "string") return null;
  return { before, after };
};

export const emptyCompanionTurn = (
  partial: Pick<CompanionTurn, "id" | "threadId" | "message"> & { attachments?: CompanionTurn["attachments"] },
): CompanionTurn => ({
  ...partial,
  response: "",
  process: "",
  status: "running",
  sources: [],
  tools: [],
  todos: [],
  questions: [],
  mentions: [],
  model: "",
  inputTokens: null,
  outputTokens: null,
  createdAt: new Date().toISOString(),
});

export const uploadCompanionAttachment = (attachment: {
  filename: string;
  mediaType: string;
  base64Data: string;
}) => {
  const client = api as typeof api & {
    uploadCompanionAttachment: (input: {
      filename: string;
      mediaType: string;
      base64Data: string;
    }) => Promise<{ attachment: UploadedCompanionAttachment }>;
  };
  return client.uploadCompanionAttachment(attachment);
};

/** The selection a pinned quote was taken from, as a body draft target (#652 PR B). */
export const selectionPinSnapshot = (pin: SelectionAiPin): AiDraftSelectionSnapshot => ({
  text: pin.text,
  from: pin.from,
  to: pin.to,
  isInline: pin.isInline,
  mode: pin.mode,
  // Rich text: the document JSON; Markdown source: the whole source text.
  documentHash: hashAiDraftSource(pin.documentFingerprint),
});

export const matchSkill = (text: string) => {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const skill = SKILLS.find((item) => lower === item.command || lower.startsWith(`${item.command} `));
  if (!skill) return null;
  return { id: skill.id, rest: trimmed.slice(skill.command.length).trim() };
};

export const mergeReasoning = (previous: string, next: string) => {
  if (!next) return previous;
  if (!previous || next.startsWith(previous)) return next;
  if (previous.endsWith(next)) return previous;
  return previous + next;
};

export const linkedCompanionText = (text: string, turn: CompanionTurn) =>
  text.replace(/\[note:([^\]]+)\]/g, (_match, id: string) => {
    const source = turn.sources.find((item) => item.id === id);
    const label = (source?.title || id).replace(/[[\]]/g, "");
    return `[${label}](${createMemoLinkHref(id)})`;
  });

export const attachmentFileData = (attachment: {
  id: string;
  filename: string;
  mediaType: string;
  url?: string;
}) => ({
  id: attachment.id,
  type: "file" as const,
  url: attachment.url ?? "",
  filename: attachment.filename,
  mediaType: attachment.mediaType,
});

export const explainCompanionDiagnostics = (
  t: (key: string) => string,
  diagnostics?: CompanionFailureDiagnostics,
) => {
  if (!diagnostics) return "";
  const detail = t(`companion.failureDetails.${diagnostics.reason}`);
  const status = diagnostics.status ? ` (HTTP ${diagnostics.status})` : "";
  const gateway = diagnostics.gatewayMessage ? `: ${diagnostics.gatewayMessage}` : "";
  return `${detail}${status}${gateway}`;
};

export const explainCompanionError = (
  t: (key: string) => string,
  cause: unknown,
) => {
  const code = cause instanceof ApiRequestError ? cause.code : "";
  if (code === "companion_attachment_unsupported") return t("aiAssistant.sidebar.attachmentUnsupported");
  if (code === "companion_attachment_expired") return t("aiAssistant.sidebar.attachmentExpired");
  if (code === "ai_client_required" || code === "ai_direct_unavailable") return t("companion.clientUpdateRequired");
  if (code === "ai_not_configured") return t("companion.configureModel");
  if (code === "ai_credentials_rejected") return t("companion.credentialsRejected");
  if (code === "ai_provider_payment_required") return t("companion.providerPaymentRequired");
  if (code === "ai_provider_rate_limited") return t("companion.providerRateLimited");
  if (code === "ai_provider_request_rejected") return t("companion.providerRequestRejected");
  if (code === "companion_response_too_long") return t("companion.responseTooLong");
  if (code === "companion_memory_conflict") return t("companion.conflict");
  if (code === "companion_history_full") return t("companion.historyFull");
  if (code === "companion_action_conflict") return t("aiAssistant.sidebar.proposalConflict");
  if (code === "companion_action_unsynced") return t("companion.actions.unsynced");
  if (code === "companion_busy") return t("companion.recovered");
  if (cause instanceof ApiRequestError && cause.status === 403) return t("aiAssistant.sidebar.unavailable");
  return explainCompanionDiagnostics(t, companionFailureDiagnostics(cause)) || t("companion.failed");
};
