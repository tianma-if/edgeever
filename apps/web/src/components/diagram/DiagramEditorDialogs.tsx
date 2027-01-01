import type { MemoDetail } from "@edgeever/shared";
import { ClipboardCopyNotice } from "@/components/ClipboardCopyNotice";
import { DiagramImagePreview, type DiagramImage } from "@/components/DiagramImagePreview";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { RevisionHistoryDialog } from "@/components/dialogs/RevisionHistoryDialog";
import { ShareMemoDialog } from "@/components/dialogs/ShareMemoDialog";
import type { IdCopyNotice } from "@/components/useIdCopyNotice";
import type { EdgeEverRepository } from "@/lib/repository";

type DiagramEditorDialogsProps = {
  memo: MemoDetail;
  repository: EdgeEverRepository;
  currentMarkdown: string;
  imagePreview: DiagramImage | null;
  confirmDiscardOpen: boolean;
  historyOpen: boolean;
  shareOpen: boolean;
  memoIdCopyNotice: IdCopyNotice | null;
  onCloseImagePreview: () => void;
  onCancelDiscard: () => void;
  onConfirmDiscard: () => void;
  onCloseHistory: () => void;
  onHistoryRestored: (restoredMemo: MemoDetail) => Promise<void>;
  onShareOpenChange: (open: boolean) => void;
  t: (key: string, options?: Record<string, unknown>) => string;
};

export const DiagramEditorDialogs = ({
  memo,
  repository,
  currentMarkdown,
  imagePreview,
  confirmDiscardOpen,
  historyOpen,
  shareOpen,
  memoIdCopyNotice,
  onCloseImagePreview,
  onCancelDiscard,
  onConfirmDiscard,
  onCloseHistory,
  onHistoryRestored,
  onShareOpenChange,
  t,
}: DiagramEditorDialogsProps) => (
  <>
    {imagePreview && <DiagramImagePreview image={imagePreview} onClose={onCloseImagePreview} />}
    {confirmDiscardOpen ? (
      <AppConfirmDialog
        title={t("diagram.discardTitle")}
        description={t("diagram.discardDescription")}
        confirmLabel={t("diagram.discard")}
        tone="danger"
        onCancel={onCancelDiscard}
        onConfirm={onConfirmDiscard}
      />
    ) : null}
    {historyOpen ? (
      <RevisionHistoryDialog
        memo={memo}
        repository={repository}
        currentMarkdown={currentMarkdown}
        onClose={onCloseHistory}
        onRestored={onHistoryRestored}
      />
    ) : null}
    <ShareMemoDialog memoId={memo.id} open={shareOpen} onOpenChange={onShareOpenChange} />
    {memoIdCopyNotice?.id === memo.id ? (
      <ClipboardCopyNotice status={memoIdCopyNotice.status} showFullText>
        {t(memoIdCopyNotice.status === "copied" ? "editor.noteIdCopied" : "editor.noteIdCopyFailed", {
          id: memoIdCopyNotice.id,
          name: memoIdCopyNotice.name,
        })}
      </ClipboardCopyNotice>
    ) : null}
  </>
);
