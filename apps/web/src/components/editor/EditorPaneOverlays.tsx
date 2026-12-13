import { lazy, Suspense, type ComponentProps, type MutableRefObject, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { Pencil, Sparkles } from "lucide-react";
import { docToMarkdown, type MemoDetail, type ResourceListItem, type TiptapDoc } from "@edgeever/shared";
import { ClipboardCopyNotice } from "@/components/ClipboardCopyNotice";
import { DeferredToolLoading } from "@/components/DeferredToolLoading";
import { Button } from "@/components/ui/button";
import { AI_ASSISTANT_LAUNCHER_POSITION } from "@/lib/ai-assistant-launcher";
import { formatShortcutBinding, type ShortcutSettings } from "@/lib/app-helpers";
import { normalizeWheelDelta } from "@/lib/editor-outline";
import { localDb } from "@/lib/local-db";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";
import {
  IconTooltip,
  NoteLinkInteractionHint,
  ResourceActionMenu,
  type NoteLinkHintPosition,
} from "./EditorPaneChrome";
import { isEditorReady } from "./editor-pane-helpers";
import type { ImagePreviewRequestDetail } from "./ResizableImage";
import type { WechatCopyState } from "./useEditorDocumentActions";
import type { ResourceDialogState, ResourceMenuTarget } from "./useEditorResourceActions";

const ShareNoteImageDialog = lazy(() =>
  import("@/components/dialogs/ShareNoteImageDialog").then((module) => ({ default: module.ShareNoteImageDialog })),
);
const RevisionHistoryDialog = lazy(() =>
  import("@/components/dialogs/RevisionHistoryDialog").then((module) => ({ default: module.RevisionHistoryDialog })),
);
const ShareMemoDialog = lazy(() =>
  import("@/components/dialogs/ShareMemoDialog").then((module) => ({ default: module.ShareMemoDialog })),
);
const ConnectorPushDialog = lazy(() =>
  import("@/components/ConnectorPushDialog").then((module) => ({ default: module.ConnectorPushDialog })),
);
const AssetPickerDialog = lazy(() =>
  import("@/components/assets/AssetPickerDialog").then((module) => ({ default: module.AssetPickerDialog })),
);
const EditorResourceDialogs = lazy(() =>
  import("./EditorResourceDialogs").then((module) => ({ default: module.EditorResourceDialogs })),
);
const WeChatCopyProgress = lazy(() =>
  import("@/components/WeChatCopyProgress").then((module) => ({ default: module.WeChatCopyProgress })),
);
const ImageViewer = lazy(() =>
  import("./ImageViewer").then((module) => ({ default: module.ImageViewer })),
);

type ShareNoteImageDialogSource = ComponentProps<typeof ShareNoteImageDialog>["source"];

export type EditorPaneOverlaysProps = {
  memo: MemoDetail;
  editor: Editor | null;
  repository: EdgeEverRepository;
  title: string;
  readOnly: boolean;
  effectiveReadOnly: boolean;
  isMobileViewport: boolean;
  mobileEditingActive: boolean;
  useMobilePlainTextEditor: boolean;
  aiAssistantOpen: boolean;
  shortcutSettings: ShortcutSettings;
  editorScrollContainerRef: MutableRefObject<HTMLDivElement | null>;
  setAiLauncher: (node: HTMLButtonElement | null) => void;
  noteLinkHintPosition: NoteLinkHintPosition | null;
  noteLinkModifier: string;
  imagePreview: ImagePreviewRequestDetail | null;
  onCloseImagePreview: () => void;
  resourceMenuTarget: ResourceMenuTarget | null;
  resourceMenuLabels: ComponentProps<typeof ResourceActionMenu>["labels"];
  onResourceDownload: (target: ResourceMenuTarget) => void;
  onResourceCopy: (target: ResourceMenuTarget) => void;
  onResourceTranscribe: (target: ResourceMenuTarget) => void;
  onOpenResourceDialog: (action: ResourceDialogState["action"], target: ResourceMenuTarget) => void;
  onCancelResourceMenuHide: () => void;
  onScheduleResourceMenuHide: () => void;
  resourceDialog: ResourceDialogState | null;
  resourceDialogLabels: ComponentProps<typeof EditorResourceDialogs>["labels"];
  resourceFilename: string;
  resourceActionPending: boolean;
  resourceActionError: string | null;
  onResourceFilenameChange: (value: string) => void;
  onCloseResourceDialog: () => void;
  onResourceRename: () => void;
  onResourceDelete: () => void;
  memoIdCopyNotice: { id: string; status: "copied" | "error" } | null;
  resourceCopyNotice: "copied" | "error" | null;
  wechatCopyState: WechatCopyState;
  wechatCopyError: string | null;
  onOpenAiAssistant: () => void;
  onRequestMobileNativeEdit?: () => void;
  onStartMobileEditing: () => void;
  historyOpen: boolean;
  getMobilePlainTextValue: () => string;
  onCloseHistory: () => void;
  onHistoryRestored: (restoredMemo: MemoDetail) => Promise<void>;
  imgBedFailureDialog: ReactNode;
  assetLibraryOpen: boolean;
  onAssetLibraryOpenChange: (open: boolean) => void;
  onSelectAssetLibraryResources: (resources: ResourceListItem[]) => void | Promise<void>;
  shareOpen: boolean;
  onShareOpenChange: (open: boolean) => void;
  connectorPushOpen: boolean;
  onConnectorPushOpenChange: (open: boolean) => void;
  onConnectorMemoUpdated: () => void;
  imageShareSource: ShareNoteImageDialogSource | null;
  imageShareOpen: boolean;
  onImageShareOpenChange: (open: boolean) => void;
};

export const EditorPaneOverlays = ({
  memo,
  editor,
  repository,
  title,
  readOnly,
  effectiveReadOnly,
  isMobileViewport,
  mobileEditingActive,
  useMobilePlainTextEditor,
  aiAssistantOpen,
  shortcutSettings,
  editorScrollContainerRef,
  setAiLauncher,
  noteLinkHintPosition,
  noteLinkModifier,
  imagePreview,
  onCloseImagePreview,
  resourceMenuTarget,
  resourceMenuLabels,
  onResourceDownload,
  onResourceCopy,
  onResourceTranscribe,
  onOpenResourceDialog,
  onCancelResourceMenuHide,
  onScheduleResourceMenuHide,
  resourceDialog,
  resourceDialogLabels,
  resourceFilename,
  resourceActionPending,
  resourceActionError,
  onResourceFilenameChange,
  onCloseResourceDialog,
  onResourceRename,
  onResourceDelete,
  memoIdCopyNotice,
  resourceCopyNotice,
  wechatCopyState,
  wechatCopyError,
  onOpenAiAssistant,
  onRequestMobileNativeEdit,
  onStartMobileEditing,
  historyOpen,
  getMobilePlainTextValue,
  onCloseHistory,
  onHistoryRestored,
  imgBedFailureDialog,
  assetLibraryOpen,
  onAssetLibraryOpenChange,
  onSelectAssetLibraryResources,
  shareOpen,
  onShareOpenChange,
  connectorPushOpen,
  onConnectorPushOpenChange,
  onConnectorMemoUpdated,
  imageShareSource,
  imageShareOpen,
  onImageShareOpenChange,
}: EditorPaneOverlaysProps) => {
  const { t } = useTranslation();

  return (
    <>
      {noteLinkHintPosition && (
        <NoteLinkInteractionHint
          label={t("noteLinkPicker.openHint", { modifier: noteLinkModifier })}
          position={noteLinkHintPosition}
        />
      )}

      {imagePreview ? (
        <Suspense fallback={null}>
          <ImageViewer
            alt={imagePreview.alt}
            closeLabel={t("editor.closeImagePreview")}
            open
            src={imagePreview.url}
            viewerLabel={t("editor.imageViewer")}
            zoomInLabel={t("editor.imageZoomIn")}
            zoomOutLabel={t("editor.imageZoomOut")}
            onClose={onCloseImagePreview}
          />
        </Suspense>
      ) : null}

      {resourceMenuTarget && (
        <ResourceActionMenu
          target={resourceMenuTarget}
          canRename={Boolean(
            resourceMenuTarget.resourceId &&
            !resourceMenuTarget.resourceId.startsWith("local_resource_") &&
            editor?.isEditable &&
            !effectiveReadOnly,
          )}
          canDelete={Boolean(
            editor?.isEditable &&
            !effectiveReadOnly &&
            (resourceMenuTarget.kind === "image" || (
              resourceMenuTarget.resourceId && !resourceMenuTarget.resourceId.startsWith("local_resource_")
            )),
          )}
          canTranscribe={Boolean(
            memo?.id &&
            resourceMenuTarget.kind === "attachment" &&
            resourceMenuTarget.resourceId &&
            !resourceMenuTarget.resourceId.startsWith("local_resource_") &&
            /\.(flac|mp3|mp4|mpeg|mpga|m4a|ogg|wav|webm)$/i.test(resourceMenuTarget.filename),
          )}
          labels={resourceMenuLabels}
          onDownload={() => onResourceDownload(resourceMenuTarget)}
          onCopy={() => onResourceCopy(resourceMenuTarget)}
          onTranscribe={() => onResourceTranscribe(resourceMenuTarget)}
          onRename={() => onOpenResourceDialog("rename", resourceMenuTarget)}
          onDelete={() => onOpenResourceDialog("delete", resourceMenuTarget)}
          onMouseEnter={onCancelResourceMenuHide}
          onMouseLeave={onScheduleResourceMenuHide}
        />
      )}

      {resourceDialog && (
        <Suspense fallback={null}>
          <EditorResourceDialogs
            dialog={resourceDialog}
            labels={resourceDialogLabels}
            filename={resourceFilename}
            pending={resourceActionPending}
            error={resourceActionError}
            onFilenameChange={onResourceFilenameChange}
            onClose={onCloseResourceDialog}
            onRename={onResourceRename}
            onDelete={onResourceDelete}
          />
        </Suspense>
      )}

      {memoIdCopyNotice && (
        <ClipboardCopyNotice status={memoIdCopyNotice.status}>
          {t(memoIdCopyNotice.status === "copied" ? "editor.noteIdCopied" : "editor.noteIdCopyFailed", { id: memoIdCopyNotice.id })}
        </ClipboardCopyNotice>
      )}

      {resourceCopyNotice && (
        <ClipboardCopyNotice status={resourceCopyNotice}>
          {t(resourceCopyNotice === "copied" ? "editor.resourceActions.copied" : "editor.resourceActions.copyFailed")}
        </ClipboardCopyNotice>
      )}

      {wechatCopyState === "copying" && (
        <Suspense fallback={null}>
          <WeChatCopyProgress />
        </Suspense>
      )}

      {(wechatCopyState === "copied" || wechatCopyState === "error") && (
        <ClipboardCopyNotice status={wechatCopyState === "copied" ? "copied" : "error"}>
          {wechatCopyState === "error" && wechatCopyError ? wechatCopyError : t(wechatCopyState === "copied" ? "editor.copiedToWeChatNotice" : "editor.copyToWeChatFailed")}
        </ClipboardCopyNotice>
      )}

      {/* Overlay the article/outline; horizontal space belongs to the document. */}
      {!effectiveReadOnly && !aiAssistantOpen ? (
        <IconTooltip
          side="left"
          label={`${t("aiAssistant.open")} (${formatShortcutBinding(shortcutSettings.openAiAssistant)})`}
        >
          <Button
            type="button"
            variant="outline"
            size="icon"
            ref={setAiLauncher}
            data-ai-assistant-launcher=""
            className={cn(
              "absolute z-30 size-11 rounded-full border-slate-200 bg-card text-slate-950 shadow-[0_8px_24px_rgba(15,23,42,0.14)] hover:bg-card hover:text-slate-950",
              // The phone note view already has an edit button in this corner.
              isMobileViewport && !mobileEditingActive
                ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4"
                : AI_ASSISTANT_LAUNCHER_POSITION,
            )}
            aria-label={t("aiAssistant.open")}
            onWheel={(event) => {
              const scroller = editorScrollContainerRef.current;
              if (!scroller) return;
              const deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, scroller.clientHeight);
              const deltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, scroller.clientWidth);
              if (deltaY !== 0) scroller.scrollTop += deltaY;
              if (deltaX !== 0) scroller.scrollLeft += deltaX;
            }}
            onClick={onOpenAiAssistant}
          >
            <Sparkles className="size-5" strokeWidth={1.75} />
          </Button>
        </IconTooltip>
      ) : null}

      {isMobileViewport && !mobileEditingActive && !readOnly && (
        <Button
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-30 h-12 w-12 rounded-full shadow-lg sm:hidden"
          size="icon"
          variant="solid"
          title={t("editor.editMemo")}
          aria-label={t("editor.editMemo")}
          onClick={() => {
            if (onRequestMobileNativeEdit) {
              onRequestMobileNativeEdit();
              return;
            }
            onStartMobileEditing();
          }}
        >
          <Pencil className="h-5 w-5" />
        </Button>
      )}

      {historyOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <RevisionHistoryDialog
            currentMarkdown={
              useMobilePlainTextEditor
                ? getMobilePlainTextValue()
                : isEditorReady(editor)
                  ? docToMarkdown(editor.getJSON() as TiptapDoc)
                  : memo.contentMarkdown
            }
            memo={memo}
            repository={repository}
            onClose={onCloseHistory}
            onRestored={async (restoredMemo) => {
              await localDb.drafts.delete(restoredMemo.id);
              await onHistoryRestored(restoredMemo);
            }}
          />
        </Suspense>
      )}

      {imgBedFailureDialog}
      {assetLibraryOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <AssetPickerDialog
            open
            repository={repository}
            readOnly={effectiveReadOnly}
            onOpenChange={onAssetLibraryOpenChange}
            onSelect={onSelectAssetLibraryResources}
          />
        </Suspense>
      )}
      {shareOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ShareMemoDialog memoId={memo.id} open={shareOpen} onOpenChange={onShareOpenChange} />
        </Suspense>
      )}
      {connectorPushOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ConnectorPushDialog
            open={connectorPushOpen}
            onOpenChange={onConnectorPushOpenChange}
            memoId={memo.id}
            title={title || memo.title || "Untitled"}
            markdown={memo.contentMarkdown}
            tags={memo.tags}
            onMemoUpdated={onConnectorMemoUpdated}
          />
        </Suspense>
      )}

      {imageShareSource && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ShareNoteImageDialog
            open={imageShareOpen}
            source={imageShareSource}
            onOpenChange={onImageShareOpenChange}
          />
        </Suspense>
      )}
    </>
  );
};
