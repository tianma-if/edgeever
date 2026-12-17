import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { Editor } from "@tiptap/react";
import { BOOKMARK_CARD_NODE_TYPE, parseExternalBookmarkUrl, type MemoDetail } from "@edgeever/shared";
import {
  formatMarkdownLink,
  insertMarkdownSnippet,
  isAttachmentLinkHref,
} from "@/lib/editor-external-link";
import { isEditorReady } from "./editor-pane-helpers";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import {
  applyMathFormula,
  deleteMathFormula,
  resolveMathFormulaTarget,
  selectedTextAsLatex,
  type MathFormulaDraft,
} from "./math-formula";

export type ExternalLinkDraft = {
  href: string;
  text: string;
  showTextField: boolean;
  canRemove: boolean;
};

type UseEditorLinkAndMathDialogsOptions = {
  editor: Editor | null;
  memo: MemoDetail | null;
  effectiveReadOnly: boolean;
  desktopReadingProtection: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  markdownSource: string;
  setMarkdownSource: (value: string) => void;
  markdownSourceEditorRef: MutableRefObject<MarkdownSourceEditorRef | null>;
  markDirtyStatus: () => void;
  editorStateVersion: number;
  openExternalLinkDialogRef: MutableRefObject<() => void>;
  openMathFormulaRef: MutableRefObject<(kind?: "inline" | "block", range?: { from: number; to: number }) => void>;
  mathClickRef: MutableRefObject<(node: { attrs: Record<string, unknown> }, pos: number, kind: "inline" | "block") => void>;
};

export const useEditorLinkAndMathDialogs = ({
  editor,
  memo,
  effectiveReadOnly,
  desktopReadingProtection,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  markdownSource,
  setMarkdownSource,
  markdownSourceEditorRef,
  markDirtyStatus,
  editorStateVersion,
  openExternalLinkDialogRef,
  openMathFormulaRef,
  mathClickRef,
}: UseEditorLinkAndMathDialogsOptions) => {
  const [externalLinkDialogOpen, setExternalLinkDialogOpen] = useState(false);
  const [externalLinkDraft, setExternalLinkDraft] = useState<ExternalLinkDraft>({
    href: "",
    text: "",
    showTextField: true,
    canRemove: false,
  });
  const [mathFormulaOpen, setMathFormulaOpen] = useState(false);
  const [mathFormulaDraft, setMathFormulaDraft] = useState<MathFormulaDraft | null>(null);
  const mathFormulaDraftRef = useRef<MathFormulaDraft | null>(null);

  useEffect(() => {
    if (!desktopReadingProtection) return;
    setExternalLinkDialogOpen(false);
    setMathFormulaOpen(false);
  }, [desktopReadingProtection]);

  const openExternalLinkDialog = useCallback(() => {
    if (effectiveReadOnly || !memo) {
      return;
    }

    if (useMarkdownSourceEditor) {
      const selection = markdownSourceEditorRef.current?.getSelection() ?? { from: markdownSource.length, to: markdownSource.length };
      const start = selection.from;
      const end = selection.to;
      const selected = markdownSource.slice(start, end);
      const looksLikeUrl = /^(https?:\/\/\S+|www\.\S+)$/i.test(selected.trim());
      setExternalLinkDraft({
        href: looksLikeUrl ? selected.trim() : "",
        text: looksLikeUrl ? "" : selected,
        showTextField: !selected.trim() || looksLikeUrl,
        canRemove: false,
      });
      setExternalLinkDialogOpen(true);
      return;
    }

    if (!isEditorReady(editor) || useMobilePlainTextEditor) {
      return;
    }

    if (editor.isActive("link")) {
      const href = String(editor.getAttributes("link").href ?? "");
      if (isAttachmentLinkHref(href)) {
        return;
      }
      editor.chain().focus().extendMarkRange("link").run();
    }

    const { from, to, empty } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, " ");
    const activeHref = editor.isActive("link") ? String(editor.getAttributes("link").href ?? "") : "";
    const looksLikeUrl = empty
      ? false
      : /^(https?:\/\/\S+|www\.\S+)$/i.test(selectedText.trim());

    setExternalLinkDraft({
      href: activeHref || (looksLikeUrl ? selectedText.trim() : ""),
      text: selectedText,
      showTextField: empty && !activeHref,
      canRemove: Boolean(activeHref) && !isAttachmentLinkHref(activeHref),
    });
    setExternalLinkDialogOpen(true);
  }, [
    editor,
    effectiveReadOnly,
    markdownSource,
    markdownSourceEditorRef,
    memo,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  openExternalLinkDialogRef.current = openExternalLinkDialog;

  const openMathFormula = useCallback((kind: "inline" | "block" = "inline", range?: { from: number; to: number }) => {
    if (effectiveReadOnly || !isEditorReady(editor) || useMarkdownSourceEditor || useMobilePlainTextEditor) {
      return;
    }

    if (!range) {
      const existing = resolveMathFormulaTarget(editor);
      if (existing) {
        mathFormulaDraftRef.current = existing;
        setMathFormulaDraft(existing);
        setMathFormulaOpen(true);
        return;
      }
    }

    const from = range?.from ?? editor.state.selection.from;
    const to = range?.to ?? editor.state.selection.to;
    const draft: MathFormulaDraft = {
      kind,
      latex: range ? "" : selectedTextAsLatex(editor),
      from,
      to,
    };
    mathFormulaDraftRef.current = draft;
    setMathFormulaDraft(draft);
    setMathFormulaOpen(true);
  }, [editor, effectiveReadOnly, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  openMathFormulaRef.current = openMathFormula;
  mathClickRef.current = (node, pos, kind) => {
    if (effectiveReadOnly || !isEditorReady(editor) || useMarkdownSourceEditor || useMobilePlainTextEditor) {
      return;
    }
    const existing = resolveMathFormulaTarget(editor, pos) ?? {
      kind,
      latex: String(node.attrs.latex ?? ""),
      pos,
    };
    mathFormulaDraftRef.current = existing;
    setMathFormulaDraft(existing);
    setMathFormulaOpen(true);
  };

  const applyExternalLink = useCallback(
    ({ href, text }: { href: string; text: string }) => {
      if (effectiveReadOnly) {
        return;
      }

      if (useMarkdownSourceEditor) {
        const selection = markdownSourceEditorRef.current?.getSelection() ?? { from: markdownSource.length, to: markdownSource.length };
        const start = selection.from;
        const end = selection.to;
        const selected = markdownSource.slice(start, end);
        const label = selected.trim() ? selected : text;
        const snippet = formatMarkdownLink(label, href);
        const { next, caret } = insertMarkdownSnippet(markdownSource, snippet, start, end);
        setMarkdownSource(next);
        markDirtyStatus();
        window.requestAnimationFrame(() => {
          markdownSourceEditorRef.current?.focus();
          markdownSourceEditorRef.current?.setSelection(caret, caret);
        });
        return;
      }

      if (!isEditorReady(editor)) {
        return;
      }

      const inLink = editor.isActive("link");
      if (inLink) {
        editor.chain().focus().extendMarkRange("link").run();
      }

      const { from, to, empty } = editor.state.selection;
      const selectedText = editor.state.doc.textBetween(from, to, "\n");

      if (!empty || inLink) {
        const label = selectedText || text || href;
        editor
          .chain()
          .focus()
          .insertContentAt(
            { from, to },
            {
              type: "text",
              text: label,
              marks: [{ type: "link", attrs: { href, target: "_blank" } }],
            },
          )
          .run();
        return;
      }

      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: text || href,
          marks: [{ type: "link", attrs: { href, target: "_blank" } }],
        })
        .run();
    },
    [editor, effectiveReadOnly, markDirtyStatus, markdownSource, markdownSourceEditorRef, setMarkdownSource, useMarkdownSourceEditor],
  );

  const applyBookmarkCard = useCallback(
    ({ href, text }: { href: string; text: string }) => {
      if (effectiveReadOnly || useMarkdownSourceEditor || useMobilePlainTextEditor || !isEditorReady(editor)) {
        return;
      }
      const parsed = parseExternalBookmarkUrl(href);
      if (!parsed) return;
      const title = text && text !== href && text !== parsed.url ? text : "";
      editor
        .chain()
        .focus()
        .insertContent([
          { type: BOOKMARK_CARD_NODE_TYPE, attrs: { url: parsed.url, title } },
          { type: "paragraph" },
        ])
        .run();
    },
    [editor, effectiveReadOnly, useMarkdownSourceEditor, useMobilePlainTextEditor],
  );

  const removeExternalLink = useCallback(() => {
    if (!isEditorReady(editor) || effectiveReadOnly) {
      return;
    }
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
  }, [editor, effectiveReadOnly]);

  const externalLinkActive = useMemo(() => {
    void editorStateVersion;
    if (!isEditorReady(editor) || useMarkdownSourceEditor || useMobilePlainTextEditor) {
      return false;
    }
    try {
      if (!editor.isActive("link")) {
        return false;
      }
      const href = String(editor.getAttributes("link").href ?? "");
      return Boolean(href) && !isAttachmentLinkHref(href);
    } catch {
      return false;
    }
  }, [editor, editorStateVersion, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const handleApplyMathFormula = useCallback((draft: MathFormulaDraft) => {
    if (!isEditorReady(editor) || effectiveReadOnly) return;
    const stored = mathFormulaDraftRef.current;
    applyMathFormula(editor, {
      ...draft,
      from: stored?.from ?? draft.from,
      to: stored?.to ?? draft.to,
      pos: stored?.pos ?? draft.pos,
    });
    // Keep the selection the insert left after the formula; focusing
    // `from` put the caret back in front of it, so typing went there.
    editor.chain().focus(null, { scrollIntoView: true }).run();
  }, [editor, effectiveReadOnly]);

  const handleRemoveMathFormula = useMemo(() => {
    if (!mathFormulaDraft || typeof mathFormulaDraft.pos !== "number") return undefined;
    return () => {
      if (!isEditorReady(editor) || effectiveReadOnly) return;
      const stored = mathFormulaDraftRef.current;
      const pos = stored?.pos ?? mathFormulaDraft.pos;
      if (typeof pos !== "number") return;
      deleteMathFormula(editor, { kind: stored?.kind ?? mathFormulaDraft.kind, pos });
      editor.chain().focus(pos, { scrollIntoView: true }).run();
    };
  }, [editor, effectiveReadOnly, mathFormulaDraft]);

  return {
    externalLinkDialogOpen,
    setExternalLinkDialogOpen,
    externalLinkDraft,
    openExternalLinkDialog,
    applyExternalLink,
    applyBookmarkCard,
    removeExternalLink,
    externalLinkActive,
    mathFormulaOpen,
    setMathFormulaOpen,
    mathFormulaDraft,
    openMathFormula,
    handleApplyMathFormula,
    handleRemoveMathFormula,
  };
};
