import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { parseMemoLinkTarget, type MemoLinkTarget } from "@edgeever/shared";
import type {
  NoteLinkInvalidReason,
  NoteLinkResolution,
  NoteLinkTargetSummary,
} from "@/lib/note-link-validation";

export const NOTE_REFERENCE_CARD_PLUGIN_KEY = new PluginKey("edgeever-note-reference-card");
export const NOTE_REFERENCE_CARD_REFRESH_META = "edgeeverNoteReferenceCardRefresh";

const CARD_ALLOWED_PARENTS = new Set(["doc", "blockquote", "detailsContent"]);

export type NoteReferenceCardStatus = "valid" | "invalid" | "offline" | "loading";

export type NoteReferenceCardLabels = {
  linkedNoteFallback: string;
  loading: string;
  unavailable: string;
  deleted: string;
  forbidden: string;
  offline: string;
  retry: string;
  remove: string;
};

export type StandaloneNoteLinkMatch = {
  pos: number;
  nodeSize: number;
  contentStart: number;
  contentEnd: number;
  memoId: string;
  heading: string | null;
};

export type NoteReferenceCardStateSnapshot = {
  resolutions: Readonly<Record<string, NoteLinkResolution>>;
  notebookNames: ReadonlyMap<string, string>;
  labels: NoteReferenceCardLabels;
  editable: boolean;
  /** True when the document is rendered without private workspace lookups (e.g. demo/public). */
  validationEnabled: boolean;
};

const getMemoLinkTargetFromTextNode = (node: ProseMirrorNode): MemoLinkTarget | null => {
  if (!node.isText) return null;
  for (const mark of node.marks) {
    if (mark.type.name !== "link") continue;
    const target = parseMemoLinkTarget(mark.attrs?.href);
    if (target) return target;
  }
  return null;
};

/**
 * Finds paragraphs whose entire non-whitespace content is a single internal
 * note link (`#memo=<id>` or `#memo=<id>&heading=<section>`). Inline mentions
 * inside prose sentences or inside tables/lists are excluded so they remain
 * compact inline pills.
 */
export const findStandaloneNoteLinkParagraphs = (doc: ProseMirrorNode): StandaloneNoteLinkMatch[] => {
  const matches: StandaloneNoteLinkMatch[] = [];
  doc.descendants((node, pos, parent) => {
    if (node.type.name !== "paragraph") {
      return true;
    }
    if (!parent || !CARD_ALLOWED_PARENTS.has(parent.type.name)) {
      return false;
    }
    if (node.childCount === 0) {
      return false;
    }

    let targetMemoId: string | null = null;
    let targetHeading: string | null = null;
    let valid = true;

    node.forEach((child) => {
      if (!valid) return;
      if (!child.isText) {
        valid = false;
        return;
      }
      const text = child.text ?? "";
      if (text.trim().length === 0) {
        return;
      }
      const target = getMemoLinkTargetFromTextNode(child);
      if (!target) {
        valid = false;
        return;
      }
      if (targetMemoId && (targetMemoId !== target.memoId || targetHeading !== target.heading)) {
        valid = false;
        return;
      }
      targetMemoId = target.memoId;
      targetHeading = target.heading;
    });

    if (valid && targetMemoId) {
      matches.push({
        pos,
        nodeSize: node.nodeSize,
        contentStart: pos + 1,
        contentEnd: pos + node.nodeSize - 1,
        memoId: targetMemoId,
        heading: targetHeading,
      });
    }

    return false;
  });

  return matches;
};

export const collectStandaloneNoteCardIds = (doc: ProseMirrorNode): string[] => {
  const seen = new Set<string>();
  for (const match of findStandaloneNoteLinkParagraphs(doc)) {
    seen.add(match.memoId);
  }
  return [...seen];
};

type NoteIconKind =
  | "note"
  | "table"
  | "diagram"
  | "poster"
  | "infographic"
  | "whiteboard"
  | "html"
  | "video"
  | "invalid"
  | "offline";

const resolveNoteIconKind = (
  status: NoteReferenceCardStatus,
  memo: NoteLinkTargetSummary | null,
): NoteIconKind => {
  if (status === "invalid") return "invalid";
  if (status === "offline") return "offline";
  if (!memo) return "note";
  if (memo.structuredTable) return "table";
  if (memo.diagramKind) return "diagram";
  if (memo.poster) return "poster";
  if (memo.infographic) return "infographic";
  if (memo.whiteboard) return "whiteboard";
  if (memo.html) return "html";
  if (memo.videoNote) return "video";
  return "note";
};

const ICON_SVG_MARKUP: Record<NoteIconKind, string> = {
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
  table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/></svg>',
  diagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="8" height="6" x="8" y="3" rx="1.5"/><rect width="8" height="6" x="2" y="15" rx="1.5"/><rect width="8" height="6" x="14" y="15" rx="1.5"/><path d="M12 9v3"/><path d="M6 15v-3h12v3"/></svg>',
  poster: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
  infographic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16v-5"/><path d="M12 16V8"/><path d="M17 16v-3"/></svg>',
  whiteboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19 21 10a2.12 2.12 0 0 0-3-3L9 16l-2 5 5-2Z"/><path d="M3 21h18"/></svg>',
  html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="14" x="3" y="5" rx="2"/><path d="m10 9 5 3-5 3Z"/></svg>',
  invalid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>',
  offline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2 22 22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M12 20h.01"/></svg>',
};

const ARROW_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>';
const RETRY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
const REMOVE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

export const resolveInvalidReasonLabel = (
  reason: NoteLinkInvalidReason | null,
  labels: NoteReferenceCardLabels,
): string => {
  if (reason === "deleted") return labels.deleted;
  if (reason === "forbidden") return labels.forbidden;
  return labels.unavailable;
};

export const formatNoteReferenceCardMeta = ({
  status,
  memo,
  reason,
  notebookName,
  heading,
  labels,
}: {
  status: NoteReferenceCardStatus;
  memo: NoteLinkTargetSummary | null;
  reason: NoteLinkInvalidReason | null;
  notebookName: string | null;
  heading?: string | null;
  labels: NoteReferenceCardLabels;
}): string => {
  if (status === "invalid") {
    return resolveInvalidReasonLabel(reason, labels);
  }
  if (status === "offline") {
    return labels.offline;
  }
  if (status === "loading") {
    return labels.loading;
  }
  const parts: string[] = [];
  if (heading) parts.push(`# ${heading}`);
  if (notebookName) parts.push(notebookName);
  const excerpt = memo?.excerpt?.replace(/\s+/g, " ").trim() ?? "";
  if (excerpt) parts.push(excerpt);
  return parts.length > 0 ? parts.join(" · ") : labels.linkedNoteFallback;
};

export const buildNoteReferenceCardDecorations = (
  doc: ProseMirrorNode,
  snapshot: NoteReferenceCardStateSnapshot,
): DecorationSet => {
  const matches = findStandaloneNoteLinkParagraphs(doc);
  if (matches.length === 0) return DecorationSet.empty;

  const decorations: Decoration[] = [];

  for (const match of matches) {
    const resolution = snapshot.resolutions[match.memoId];
    const status: NoteReferenceCardStatus = !snapshot.validationEnabled
      ? "valid"
      : !resolution
        ? "loading"
        : resolution.status;
    const memo = resolution?.status === "valid" ? resolution.memo : null;
    const reason = resolution?.status === "invalid" ? resolution.reason : null;
    const notebookName = memo ? (snapshot.notebookNames.get(memo.notebookId) ?? null) : null;
    const iconKind = resolveNoteIconKind(status, memo);
    const metaText = formatNoteReferenceCardMeta({
      status,
      memo,
      reason,
      notebookName,
      heading: match.heading,
      labels: snapshot.labels,
    });
    const widgetKeyPrefix = `${match.memoId}:${match.heading ?? ""}:${status}:${iconKind}:${snapshot.editable ? "e" : "r"}`;

    decorations.push(
      Decoration.node(match.pos, match.pos + match.nodeSize, {
        class: `edgeever-note-card-paragraph edgeever-note-card-${status}`,
        "data-note-card": "true",
        "data-note-card-memo-id": match.memoId,
        ...(match.heading ? { "data-note-card-heading": match.heading } : {}),
        "data-note-card-status": status,
        ...(reason ? { "data-note-card-reason": reason } : {}),
      }),
    );

    decorations.push(
      Decoration.widget(
        match.contentStart,
        (view) => {
          const ownerDocument = view.dom.ownerDocument ?? document;
          const icon = ownerDocument.createElement("span");
          icon.className = "edgeever-note-card-icon";
          icon.setAttribute("contenteditable", "false");
          icon.setAttribute("aria-hidden", "true");
          icon.innerHTML = ICON_SVG_MARKUP[iconKind];
          return icon;
        },
        { side: -1, key: `icon:${widgetKeyPrefix}` },
      ),
    );

    decorations.push(
      Decoration.widget(
        match.contentEnd,
        (view) => {
          const ownerDocument = view.dom.ownerDocument ?? document;
          const meta = ownerDocument.createElement("span");
          meta.className = "edgeever-note-card-meta";
          meta.setAttribute("contenteditable", "false");
          meta.textContent = metaText;
          return meta;
        },
        { side: 1, key: `meta:${widgetKeyPrefix}:${metaText}` },
      ),
    );

    decorations.push(
      Decoration.widget(
        match.contentEnd,
        (view) => {
          const ownerDocument = view.dom.ownerDocument ?? document;
          const actions = ownerDocument.createElement("span");
          actions.className = "edgeever-note-card-actions";
          actions.setAttribute("contenteditable", "false");

          if (status === "offline") {
            const retryButton = ownerDocument.createElement("button");
            retryButton.type = "button";
            retryButton.className = "edgeever-note-card-action-btn";
            retryButton.dataset.noteCardAction = "retry";
            retryButton.dataset.noteCardMemoId = match.memoId;
            retryButton.setAttribute("aria-label", snapshot.labels.retry);
            retryButton.innerHTML = RETRY_SVG;
            actions.appendChild(retryButton);
          } else if (status === "valid" || status === "loading") {
            const arrow = ownerDocument.createElement("span");
            arrow.className = "edgeever-note-card-arrow";
            arrow.setAttribute("aria-hidden", "true");
            arrow.innerHTML = ARROW_SVG;
            actions.appendChild(arrow);
          }

          if (snapshot.editable) {
            const removeButton = ownerDocument.createElement("button");
            removeButton.type = "button";
            removeButton.className = "edgeever-note-card-action-btn edgeever-note-card-remove-btn";
            removeButton.dataset.noteCardAction = "remove";
            removeButton.dataset.noteCardPos = String(match.pos);
            removeButton.dataset.noteCardSize = String(match.nodeSize);
            removeButton.setAttribute("aria-label", snapshot.labels.remove);
            removeButton.innerHTML = REMOVE_SVG;
            actions.appendChild(removeButton);
          }

          return actions;
        },
        { side: 1, key: `actions:${widgetKeyPrefix}:${match.pos}:${match.nodeSize}` },
      ),
    );
  }

  return DecorationSet.create(doc, decorations);
};

export const createNoteReferenceCardExtension = ({
  getState,
}: {
  getState: () => NoteReferenceCardStateSnapshot;
}) => Extension.create({
  name: "edgeeverNoteReferenceCard",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: NOTE_REFERENCE_CARD_PLUGIN_KEY,
        props: {
          decorations(state) {
            return buildNoteReferenceCardDecorations(state.doc, getState());
          },
        },
      }),
    ];
  },
});
