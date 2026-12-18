import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Compartment } from "@codemirror/state";
import { EditorView } from "@uiw/react-codemirror";
import type { ResolvedNoteProse } from "@edgeever/shared";
import { cn } from "@/lib/utils";
import {
  blockRestrictedPreviewAction,
  isEditablePreviewControl,
  isRestrictedPreviewShortcut,
} from "@/lib/preview-action-guard";
import { assetTextEditorTheme } from "./asset-text-editor-theme";
import {
  canRenderAssetMarkdown,
  createAssetTextEditorState,
  isMarkdownAssetLanguage,
  loadAssetTextLanguageExtension,
} from "./asset-text-document";
import { CODE_MIRROR_THEME_MAP } from "./editor/MarkdownSourceEditor";
import { useMarkdownTheme } from "./ThemeProvider";

const AssetMarkdownPreview = lazy(() => import("./AssetMarkdownPreview").then((module) => ({
  default: module.AssetMarkdownPreview,
})));

type AssetTextPreviewProps = {
  text: string;
  filename: string;
  language?: string | null;
  byteSize?: number | null;
  noteProse: ResolvedNoteProse;
  attachmentDownloads?: boolean;
  allowCopy?: boolean;
  allowImagePreview?: boolean;
  className?: string;
  wideContent?: boolean;
  diagramControls?: boolean;
  tableScrollHint?: boolean;
};

const blockCopy = (event: ClipboardEvent | MouseEvent) => {
  if (isEditablePreviewControl(event.target)) return;
  blockRestrictedPreviewAction(event);
};

const blockShortcut = (event: ReactKeyboardEvent<HTMLDivElement>) => {
  if (isEditablePreviewControl(event.target) || !isRestrictedPreviewShortcut(event)) return;
  blockRestrictedPreviewAction(event);
};

/** Share-record attachment preview that reuses the asset page renderers. */
export const AssetTextPreview = ({
  text,
  filename,
  language,
  byteSize,
  noteProse,
  attachmentDownloads = true,
  allowCopy = true,
  allowImagePreview = true,
  className,
  wideContent = false,
  diagramControls = false,
  tableScrollHint = false,
}: AssetTextPreviewProps) => {
  const { t } = useTranslation();
  const { markdownTheme } = useMarkdownTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const resolvedByteSize = byteSize ?? new TextEncoder().encode(text).byteLength;
  const markdownAvailable = isMarkdownAssetLanguage(language)
    && canRenderAssetMarkdown(language, resolvedByteSize)
    && !previewFailed;

  useEffect(() => {
    setPreviewFailed(false);
  }, [language, text]);

  useEffect(() => {
    if (markdownAvailable) return;
    const container = containerRef.current;
    if (!container) return;

    container.replaceChildren();
    const languageCompartment = new Compartment();
    const state = createAssetTextEditorState({
      text,
      mode: "preview",
      extensions: [
        CODE_MIRROR_THEME_MAP[markdownTheme],
        languageCompartment.of([]),
        assetTextEditorTheme,
        EditorView.contentAttributes.of({
          "aria-label": t("assets.editor.textareaLabel", { filename }),
          spellcheck: "false",
        }),
      ],
    });
    const view = new EditorView({ state, parent: container });
    viewRef.current = view;
    let cancelled = false;
    void loadAssetTextLanguageExtension(language || "text").then((extension) => {
      if (cancelled || viewRef.current !== view) return;
      view.dispatch({ effects: languageCompartment.reconfigure(extension) });
    }).catch(() => undefined);

    return () => {
      cancelled = true;
      viewRef.current = null;
      view.destroy();
      container.replaceChildren();
    };
  }, [filename, language, markdownAvailable, markdownTheme, t, text]);

  if (markdownAvailable) {
    return (
      <div
        className={cn("h-full w-full", !allowCopy && "select-none", className)}
        onCopyCapture={allowCopy ? undefined : blockCopy}
        onCutCapture={allowCopy ? undefined : blockCopy}
        onContextMenuCapture={allowCopy ? undefined : blockCopy}
        onDragStartCapture={allowCopy ? undefined : blockCopy}
        onKeyDownCapture={allowCopy ? undefined : blockShortcut}
      >
        <Suspense
          fallback={(
            <div className="asset-text-preview flex h-full w-full items-center justify-center bg-card" role="status">
              <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
            </div>
          )}
        >
          <AssetMarkdownPreview
            markdown={text}
            noteProse={noteProse}
            attachmentDownloads={attachmentDownloads}
            allowCopy={allowCopy}
            allowImagePreview={allowImagePreview}
            wideContent={wideContent}
            diagramControls={diagramControls}
            tableScrollHint={tableScrollHint}
            onRenderError={() => setPreviewFailed(true)}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn("asset-text-preview h-full w-full", !allowCopy && "select-none", className)}
      onCopyCapture={allowCopy ? undefined : blockCopy}
      onCutCapture={allowCopy ? undefined : blockCopy}
      onContextMenuCapture={allowCopy ? undefined : blockCopy}
      onDragStartCapture={allowCopy ? undefined : blockCopy}
      onKeyDownCapture={allowCopy ? undefined : blockShortcut}
    />
  );
};
