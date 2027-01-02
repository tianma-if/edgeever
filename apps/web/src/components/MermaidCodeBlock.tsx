import { Suspense, useContext, useEffect, useRef, useState } from "react";
import { NodeViewContent, NodeViewWrapper, useEditorState, type NodeViewProps } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { Check, ChevronsDownUp, ChevronsUpDown, CircleAlert, Code2, Copy, Maximize2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { MERMAID_THEME_PALETTES, useMermaidTheme } from "./ThemeProvider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { FRONT_MATTER_LANGUAGE, normalizeCodeBlockTitle } from "@edgeever/shared";
import { HTML_NOTE_LANGUAGE } from "@edgeever/shared/note-import/types";
import { HtmlNotePreview } from "./HtmlNotePreview";
import { CodeBlockHeading } from "./CodeBlockHeading";
import { isAppleShortcutPlatform } from "@/lib/app-helpers";
import { copyTextToClipboard } from "@/lib/clipboard";
import { useCodeBlockCollapsePreference } from "@/lib/code-block-collapse-preference";
import { AllCodeBlocksCollapseContext } from "@/lib/all-code-blocks-collapse";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import { deleteCodeBlockAt, getCodeBlockLanguageValue, insertBlankLineBetweenCodeBlocks, rememberCodeBlockLanguage, syncNoteCodeBlockLanguages } from "@/lib/code-block";
import { mermaidDisplayScale } from "@/lib/mermaid-svg";
import { lazyWithRetry } from "@/lib/lazy-with-retry";

const MermaidViewer = lazyWithRetry(() =>
  import("./MermaidViewer").then((module) => ({ default: module.MermaidViewer })),
);

const CodeBlockGapButton = ({ label, onInsert }: { label: string; onInsert: () => void }) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const onInsertRef = useRef(onInsert);
  onInsertRef.current = onInsert;

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;
    // ProseMirror listens on the editor root and would turn Enter into a newline
    // inside the code block before the button receives its synthetic click.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        event.stopPropagation();
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      onInsertRef.current();
    };
    button.addEventListener("keydown", handleKeyDown);
    return () => button.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div className="edgeever-code-block-gap" contentEditable={false}>
      <button
        ref={buttonRef}
        type="button"
        className="edgeever-code-block-gap-button"
        aria-label={label}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onInsert();
        }}
        onMouseDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
};

export const MermaidCodeBlock = ({ editor, getPos, node, updateAttributes }: NodeViewProps) => {
  const { t } = useTranslation();
  const { mermaidTheme } = useMermaidTheme();
  const rawLanguage = typeof node.attrs.language === "string" ? node.attrs.language : null;
  const language = getCodeBlockLanguageValue(rawLanguage);
  const title = normalizeCodeBlockTitle(node.attrs.title);
  const source = node.textContent.trim();
  const isMermaid = language === "mermaid";
  const changeLanguage = (nextLanguage: string) => {
    rememberCodeBlockLanguage(nextLanguage);
    updateAttributes({ language: nextLanguage });
  };
  const changeTitle = (nextTitle: string | null) => updateAttributes({ title: nextTitle });
  const [deleteTarget, setDeleteTarget] = useState<{ position: number; node: NodeViewProps["node"] } | null>(null);
  const requestDeleteBlock = () => {
    if (typeof getPos !== "function") return;
    const position = getPos();
    if (typeof position !== "number") return;
    setDeleteTarget({ position, node });
  };
  const confirmDeleteBlock = () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    const position = typeof getPos === "function" ? getPos() : target.position;
    if (typeof position !== "number") return;
    const current = editor.state.doc.nodeAt(position);
    if (!current || current.type.name !== "codeBlock" || !current.eq(target.node)) return;
    deleteCodeBlockAt(editor, position);
  };
  // setEditable() does not re-render React node views, so reading editor.isEditable during
  // render leaves these controls stuck on the value captured when the view was created.
  const isEditable = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => activeEditor?.isEditable ?? false,
  });
  const canInsertBlankLineAfter = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => {
      if (!activeEditor?.isEditable) return false;
      const position = typeof getPos === "function" ? getPos() : null;
      if (typeof position !== "number") return false;
      const current = activeEditor.state.doc.nodeAt(position);
      if (current?.type.name !== "codeBlock" || current.attrs.language === FRONT_MATTER_LANGUAGE) return false;
      const boundary = position + current.nodeSize;
      if (boundary >= activeEditor.state.doc.content.size) return false;
      const $boundary = activeEditor.state.doc.resolve(boundary);
      return $boundary.nodeBefore === current
        && $boundary.nodeAfter?.type.name === "codeBlock"
        && $boundary.nodeAfter.attrs.language !== FRONT_MATTER_LANGUAGE;
    },
  });
  const [svg, setSvg] = useState("");
  const [sourceVisible, setSourceVisible] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [renderState, setRenderState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [isInViewport, setIsInViewport] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [copyTooltipOpen, setCopyTooltipOpen] = useState(false);
  const [caretInside, setCaretInside] = useState(false);
  const collapseByDefault = useCodeBlockCollapsePreference();
  // Readers can't change the setting, and a shared note should open with its code readable.
  const defaultCollapsed = isEditable && collapseByDefault;
  const allCodeBlocksCollapse = useContext(AllCodeBlocksCollapseContext);
  const collapseMinLines = useContext(CodeCollapseMinLinesContext);
  const [collapsed, setCollapsed] = useState(() => (allCodeBlocksCollapse ? allCodeBlocksCollapse.collapsed : defaultCollapsed));
  // shortcut: counts source lines, so a single very long wrapped line is not collapsible, upgrade to a scrollHeight probe if that matters.
  const htmlPreview = rawLanguage === HTML_NOTE_LANGUAGE && !isEditable;
  const collapsible = !htmlPreview && !isMermaid && node.textContent.split("\n").length > collapseMinLines;
  // The rendered state, not the stored intent: a caret inside a collapsed block shows it
  // expanded, and the button has to describe and toggle what the reader actually sees.
  const isCollapsed = collapsible && collapsed && !caretInside;
  const copyLabel = t(copyState === "copied" ? "editorToolbar.codeCopied" : copyState === "error" ? "editorToolbar.codeCopyFailed" : "editorToolbar.copyCode");
  const previewRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const isInViewportRef = useRef(isInViewport);
  const renderedKeyRef = useRef<string | null>(null);
  isInViewportRef.current = isInViewport;

  // One effect owns both inputs: the setting has to re-apply to blocks already on screen,
  // and a share page batch action has to reach them too. Reading both here keeps the
  // result independent of which effect happens to be declared first.
  useEffect(() => {
    setCollapsed(allCodeBlocksCollapse ? allCodeBlocksCollapse.collapsed : defaultCollapsed);
    if (allCodeBlocksCollapse) setCaretInside(false);
  }, [allCodeBlocksCollapse, defaultCollapsed]);

  // ProseMirror keeps DOM focus on its root, so :focus-within never matches inside
  // a node view; track the document selection instead or typing could land in
  // clipped lines. Only a caret strictly inside counts: a selection whose edge sits
  // on the node boundary (e.g. the paragraph right after the block) is not in it.
  useEffect(() => {
    if (!collapsible || !isEditable) return;
    const update = () => {
      const position = typeof getPos === "function" ? getPos() : null;
      if (typeof position !== "number") return;
      const { from, to } = editor.state.selection;
      setCaretInside(from > position && to < position + node.nodeSize);
    };
    update();
    editor.on("selectionUpdate", update);
    return () => {
      editor.off("selectionUpdate", update);
    };
  }, [collapsible, editor, getPos, isEditable, node.nodeSize]);

  useEffect(() => {
    if (!isMermaid || !source) {
      const fallback = typeof IntersectionObserver === "undefined";
      isInViewportRef.current = fallback;
      setIsInViewport(fallback);
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      isInViewportRef.current = true;
      setIsInViewport(true);
      return;
    }
    const preview = previewRef.current;
    if (!preview) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries.at(-1);
        if (!latest) return;
        isInViewportRef.current = latest.isIntersecting;
        setIsInViewport(latest.isIntersecting);
      },
      { rootMargin: "160px 0px" },
    );
    observer.observe(preview);
    return () => observer.disconnect();
  }, [isMermaid, source]);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || !svg) return;

    const applySize = () => {
      const root = preview.querySelector("svg");
      const viewBox = root?.viewBox?.baseVal;
      if (!viewBox?.width || !viewBox.height) return;

      const host = preview.parentElement ?? preview;
      const previewStyle = getComputedStyle(preview);
      const available = host.clientWidth
        - Number.parseFloat(previewStyle.paddingLeft)
        - Number.parseFloat(previewStyle.paddingRight)
        - Number.parseFloat(previewStyle.borderLeftWidth)
        - Number.parseFloat(previewStyle.borderRightWidth);
      const scale = mermaidDisplayScale(viewBox.width, available);
      preview.style.setProperty("--mermaid-display-width", `${Math.round(viewBox.width * scale)}px`);
      preview.style.setProperty("--mermaid-display-height", `${Math.round(viewBox.height * scale)}px`);
    };

    applySize();
    const observer = new ResizeObserver(applySize);
    observer.observe(preview.parentElement ?? preview);
    return () => observer.disconnect();
  }, [svg]);

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  const handleCopy = async () => {
    const copied = await copyTextToClipboard(node.textContent);
    setCopyState(copied ? "copied" : "error");
  };
  const insertBlankLineAfterBlock = () => {
    if (typeof getPos !== "function") return;
    const position = getPos();
    if (typeof position !== "number") return;
    if (insertBlankLineBetweenCodeBlocks(editor, position)) {
      editor.view.focus();
    }
  };

  // The hidden style drops the source from the DOM, and ProseMirror can no longer map
  // a caret inside it to a DOM position, so the next keystroke falls back to the start
  // of the document and lands in unrelated content. Checked against the rendered
  // display rather than the style name, so peek (which keeps the source, merely
  // clipped) is untouched, and enforced here rather than in the button so every way a
  // block collapses — this button, the share-page batch action, the stored setting —
  // is covered.
  useEffect(() => {
    if (!isCollapsed || !isEditable) return;
    const source = wrapperRef.current?.querySelector(".edgeever-code-source");
    if (!source || getComputedStyle(source).display !== "none") return;
    const position = typeof getPos === "function" ? getPos() : null;
    if (typeof position !== "number") return;
    const { from, to } = editor.state.selection;
    if (from <= position || to >= position + node.nodeSize) return;
    const after = position + node.nodeSize;
    // A block that ends the document has no position after it that takes a caret,
    // so give it a paragraph to land in.
    if (after < editor.state.doc.content.size) {
      editor.commands.setTextSelection(after);
    } else {
      editor.chain().insertContentAt(after, { type: "paragraph" }, { updateSelection: true }).run();
    }
  }, [editor, getPos, isCollapsed, isEditable, node.nodeSize]);

  useEffect(() => {
    if (!isMermaid || !source) {
      renderedKeyRef.current = null;
      setSvg("");
      setRenderState("idle");
      return;
    }
    const renderKey = `${mermaidTheme}\n${source}`;
    if (!isInViewport || renderedKeyRef.current === renderKey) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!isInViewportRef.current) return;
      setRenderState("loading");
      const palette = MERMAID_THEME_PALETTES[mermaidTheme];

      void import("@/lib/mermaid-renderer")
        .then(({ MermaidRenderSkippedError, renderThemedMermaidSvg }) =>
          renderThemedMermaidSvg(source, {
            palette,
            font: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
            padding: 24,
            shouldStart: () => !cancelled && isInViewportRef.current,
          })
            .then((nextSvg) => {
              if (!cancelled) {
                renderedKeyRef.current = renderKey;
                setSvg(nextSvg);
                setRenderState("ready");
              }
            })
            .catch((error) => {
              if (!cancelled) {
                if (error instanceof MermaidRenderSkippedError) {
                  setRenderState((current) => (current === "loading" ? "idle" : current));
                  return;
                }
                renderedKeyRef.current = renderKey;
                setSvg("");
                setRenderState("error");
              }
            }),
        )
        .catch(() => {
          if (!cancelled) {
            renderedKeyRef.current = renderKey;
            setSvg("");
            setRenderState("error");
          }
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isInViewport, isMermaid, mermaidTheme, source]);

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      className={isMermaid
        ? `edgeever-mermaid-code-block${sourceVisible ? " is-source-visible" : ""}`
        : `edgeever-code-block${isCollapsed ? " is-collapsed" : ""}`}
      data-language={language}
    >
      {isMermaid ? (
        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          <div className="edgeever-mermaid-header" contentEditable={false}>
            <CodeBlockHeading
              language={rawLanguage}
              description={title}
              editable={isEditable}
              onLanguageChange={changeLanguage}
              onTitleChange={changeTitle}
            />
            <div className="edgeever-mermaid-toolbar">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="edgeever-mermaid-tool-button"
                    data-state={copyState}
                    aria-label={t(copyState === "copied" ? "editorToolbar.codeCopied" : copyState === "error" ? "editorToolbar.codeCopyFailed" : "editorToolbar.copyCode")}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void handleCopy();
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    {copyState === "copied"
                      ? <Check aria-hidden="true" />
                      : copyState === "error"
                        ? <CircleAlert aria-hidden="true" />
                        : <Copy aria-hidden="true" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {t(copyState === "copied" ? "editorToolbar.codeCopied" : copyState === "error" ? "editorToolbar.codeCopyFailed" : "editorToolbar.copyCode")}
                </TooltipContent>
              </Tooltip>
              {isEditable && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="edgeever-mermaid-tool-button"
                      aria-label={t(sourceVisible ? "editorToolbar.mermaidHideSource" : "editorToolbar.mermaidShowSource")}
                      aria-pressed={sourceVisible}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setSourceVisible((visible) => !visible);
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      <Code2 aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t(sourceVisible ? "editorToolbar.mermaidHideSource" : "editorToolbar.mermaidShowSource")}
                  </TooltipContent>
                </Tooltip>
              )}
              {svg && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="edgeever-mermaid-tool-button"
                      aria-label={t("editorToolbar.mermaidOpenViewer")}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setViewerOpen(true);
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      <Maximize2 aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t("editorToolbar.mermaidOpenViewer")}</TooltipContent>
                </Tooltip>
              )}
              {isEditable && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="edgeever-mermaid-tool-button"
                      aria-label={t("editorToolbar.deleteCodeBlock")}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        requestDeleteBlock();
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t("editorToolbar.deleteCodeBlock")}
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          </div>
        </TooltipProvider>
      ) : (
        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          {/* Same bar the notebook site renders: the language plus the actions. It is
              what keeps a collapsed block on screen, so it never collapses itself. */}
          <div className="edgeever-code-header" contentEditable={false}>
            <CodeBlockHeading
              language={rawLanguage}
              description={title}
              editable={isEditable}
              onLanguageChange={changeLanguage}
              onTitleChange={changeTitle}
            />
            <div className="edgeever-code-actions">
              {collapsible && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="edgeever-code-menu-button"
                      aria-label={t(isCollapsed ? "notebookSite.expand" : "notebookSite.collapse")}
                      aria-expanded={!isCollapsed}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (isCollapsed) {
                          setCollapsed(false);
                          return;
                        }
                        // onMouseDown keeps focus in the editor, so a caret inside the block
                        // would re-expand it on the next selection change; clear it and toggle
                        // what is shown.
                        setCaretInside(false);
                        setCollapsed(true);
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      {isCollapsed
                        ? <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                        : <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t(isCollapsed ? "notebookSite.expand" : "notebookSite.collapse")}
                  </TooltipContent>
                </Tooltip>
              )}
              <Tooltip open={copyTooltipOpen} onOpenChange={setCopyTooltipOpen}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="edgeever-code-copy-button"
                    aria-label={copyLabel}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void handleCopy();
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    {copyLabel}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {copyState === "idle" && isEditable
                    ? t("editorToolbar.copyCodeLineHint", { shortcut: isAppleShortcutPlatform() ? "⌘C" : "Ctrl+C" })
                    : copyLabel}
                </TooltipContent>
              </Tooltip>
              {isEditable && (
                // Without modal={false} the menu's Radix layer blocks the next outside
                // click, so clicking collapse right after the menu does nothing.
                <DropdownMenu modal={false}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="edgeever-code-menu-button"
                          aria-label={t("editorToolbar.codeBlockActions")}
                          onMouseDown={(event) => event.preventDefault()}
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      {t("editorToolbar.codeBlockActions")}
                    </TooltipContent>
                  </Tooltip>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => syncNoteCodeBlockLanguages(editor, language, "all")}>
                      {t("editorToolbar.syncCodeLanguageAll")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={language === "plaintext"}
                      onSelect={() => syncNoteCodeBlockLanguages(editor, language, "plaintext")}
                    >
                      {t("editorToolbar.syncCodeLanguagePlaintext")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="gap-2 text-destructive focus:text-destructive"
                      onSelect={requestDeleteBlock}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("editorToolbar.deleteCodeBlock")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        </TooltipProvider>
      )}
      {isMermaid && (
        <div
          ref={previewRef}
          className="edgeever-mermaid-preview"
          contentEditable={false}
          aria-label={t("editorToolbar.mermaidPreview")}
          style={{ backgroundColor: MERMAID_THEME_PALETTES[mermaidTheme].bg }}
        >
          {!source && <p className="edgeever-mermaid-message">{t("editorToolbar.mermaidEmpty")}</p>}
          {source && renderState !== "error" && !svg && (
            <p className="edgeever-mermaid-message">{t("editorToolbar.mermaidRendering")}</p>
          )}
          {renderState === "error" && (
            <p className="edgeever-mermaid-error" role="alert">
              {t("editorToolbar.mermaidInvalid")}
            </p>
          )}
          {svg && (
            <div
              className="edgeever-mermaid-svg"
              role="img"
              aria-label={t("editorToolbar.mermaidPreview")}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          )}
        </div>
      )}
      {htmlPreview && <HtmlNotePreview source={node.textContent} />}
      <NodeViewContent
        className={isMermaid ? "edgeever-code-source edgeever-mermaid-source" : "edgeever-code-source"}
        style={htmlPreview ? { display: "none" } : undefined}
        role="textbox"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-label={isMermaid ? t("editorToolbar.mermaidSource") : undefined}
        aria-multiline="true"
        aria-readonly={!isEditable}
      />
      {isEditable && canInsertBlankLineAfter && (
        <CodeBlockGapButton
          label={t("editorToolbar.insertBlankLineBetweenCodeBlocks")}
          onInsert={insertBlankLineAfterBlock}
        />
      )}
      {isMermaid && svg && viewerOpen && (
        <Suspense fallback={null}>
          <MermaidViewer
            closeLabel={t("editorToolbar.mermaidCloseViewer")}
            fallbackBackgroundColor={MERMAID_THEME_PALETTES[mermaidTheme].bg}
            open={viewerOpen}
            resetZoomLabel={t("editorToolbar.mermaidResetZoom")}
            svg={svg}
            viewerLabel={t("editorToolbar.mermaidViewer")}
            zoomInLabel={t("editorToolbar.mermaidZoomIn")}
            zoomOutLabel={t("editorToolbar.mermaidZoomOut")}
            onClose={() => setViewerOpen(false)}
          />
        </Suspense>
      )}
      {deleteTarget && (
        <AppConfirmDialog
          title={t("editorToolbar.deleteCodeBlockConfirmTitle")}
          description={t("editorToolbar.deleteCodeBlockConfirmDescription")}
          confirmLabel={t("common.delete")}
          tone="danger"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDeleteBlock}
        />
      )}
    </NodeViewWrapper>
  );
};
