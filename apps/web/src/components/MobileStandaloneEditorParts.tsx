import {
  Bold,
  Braces,
  Check,
  ChevronDown,
  ChevronsDownUp,
  Globe,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  List,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  ListTodo,
  Minus,
  Quote,
  Redo2,
  Share2,
  Table,
  Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  MOBILE_EDITOR_TOOLBAR_ACTIONS,
  getMobileEditorToolbarActionLabel,
  type MobileEditorLocale,
  type MobileEditorToolbarActionId,
} from "@edgeever/shared/mobile-editor";
import type { ReactNode } from "react";
import type { NotebookMoveOption } from "@/lib/app-helpers";
import type { MobileEditorSaveState } from "@/lib/mobile-editor-standalone";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const MobileEditorHeader = ({
  saveLabel,
  statusClassName,
  saveState,
  onLeave,
  shareLabel,
  shareActive = false,
  shareDisabled = false,
  onShare,
}: {
  saveLabel: string;
  statusClassName: string;
  saveState: MobileEditorSaveState;
  onLeave: () => void;
  shareLabel?: string;
  shareActive?: boolean;
  shareDisabled?: boolean;
  onShare?: () => void;
}) => (
  <MobileEditorHeaderInner
    saveLabel={saveLabel}
    statusClassName={statusClassName}
    saveState={saveState}
    onLeave={onLeave}
    shareLabel={shareLabel}
    shareActive={shareActive}
    shareDisabled={shareDisabled}
    onShare={onShare}
  />
);

const MobileEditorHeaderInner = ({
  saveLabel,
  statusClassName,
  saveState,
  onLeave,
  shareLabel,
  shareActive = false,
  shareDisabled = false,
  onShare,
}: {
  saveLabel: string;
  statusClassName: string;
  saveState: MobileEditorSaveState;
  onLeave: () => void;
  shareLabel?: string;
  shareActive?: boolean;
  shareDisabled?: boolean;
  onShare?: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <header className="mobile-editor-header">
      <button className="mobile-editor-back" type="button" aria-label={t("editor.backToList")} onClick={onLeave}>
        ‹
      </button>
      <div className="mobile-editor-actions">
        <span className={`mobile-editor-status ${statusClassName}`}>{saveLabel}</span>
        {onShare && shareLabel ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="mobile-editor-share"
                type="button"
                aria-label={shareLabel}
                aria-pressed={shareActive}
                disabled={shareDisabled}
                onClick={onShare}
              >
                {shareActive ? <Globe aria-hidden="true" size={17} /> : <Share2 aria-hidden="true" size={17} />}
              </button>
            </TooltipTrigger>
            <TooltipContent>{shareLabel}</TooltipContent>
          </Tooltip>
        ) : null}
        <button className="mobile-editor-done" type="button" disabled={saveState === "loading"} onClick={onLeave}>
          {t("editor.done")}
        </button>
      </div>
    </header>
  );
};

export const MobileEditorToolbar = ({
  disabled,
  undoAvailable,
  redoAvailable,
  boldActive,
  heading1Active = false,
  heading2Active = false,
  heading3Active = false,
  bulletListActive,
  orderedListActive = false,
  taskListActive,
  increaseListIndentAvailable,
  decreaseListIndentAvailable,
  blockquoteActive,
  codeBlockActive = false,
  tableActive = false,
  detailsActive = false,
  locale,
  onUndo,
  onRedo,
  onPickImage,
  onToggleBold,
  onToggleHeading1,
  onToggleHeading2,
  onToggleHeading3,
  onToggleBulletList,
  onToggleOrderedList,
  onToggleTaskList,
  onIncreaseListIndent,
  onDecreaseListIndent,
  onToggleBlockquote,
  onToggleCodeBlock,
  onInsertTable,
  onToggleDetails,
  onSetHorizontalRule,
}: {
  disabled: boolean;
  undoAvailable: boolean;
  redoAvailable: boolean;
  boldActive: boolean;
  heading1Active?: boolean;
  heading2Active?: boolean;
  heading3Active?: boolean;
  bulletListActive: boolean;
  orderedListActive?: boolean;
  taskListActive: boolean;
  increaseListIndentAvailable: boolean;
  decreaseListIndentAvailable: boolean;
  blockquoteActive: boolean;
  codeBlockActive?: boolean;
  tableActive?: boolean;
  detailsActive?: boolean;
  locale: MobileEditorLocale;
  onUndo: () => void;
  onRedo: () => void;
  onPickImage: () => void;
  onToggleBold: () => void;
  onToggleHeading1?: () => void;
  onToggleHeading2?: () => void;
  onToggleHeading3?: () => void;
  onToggleBulletList: () => void;
  onToggleOrderedList?: () => void;
  onToggleTaskList: () => void;
  onIncreaseListIndent: () => void;
  onDecreaseListIndent: () => void;
  onToggleBlockquote: () => void;
  onToggleCodeBlock?: () => void;
  onInsertTable?: () => void;
  onToggleDetails?: () => void;
  onSetHorizontalRule: () => void;
}) => {
  const icons: Record<MobileEditorToolbarActionId, ReactNode> = {
    undo: <Undo2 aria-hidden="true" size={18} strokeWidth={2} />,
    redo: <Redo2 aria-hidden="true" size={18} strokeWidth={2} />,
    image: <ImagePlus aria-hidden="true" size={18} strokeWidth={2} />,
    bold: <Bold aria-hidden="true" size={17} strokeWidth={2.4} />,
    heading1: <Heading1 aria-hidden="true" size={18} strokeWidth={2.1} />,
    heading2: <Heading2 aria-hidden="true" size={18} strokeWidth={2.1} />,
    heading3: <Heading3 aria-hidden="true" size={18} strokeWidth={2.1} />,
    bulletList: <List aria-hidden="true" size={18} strokeWidth={2.2} />,
    orderedList: <ListOrdered aria-hidden="true" size={18} strokeWidth={2.2} />,
    taskList: <ListTodo aria-hidden="true" size={18} strokeWidth={2.1} />,
    increaseListIndent: <ListIndentIncrease aria-hidden="true" size={18} strokeWidth={2.1} />,
    decreaseListIndent: <ListIndentDecrease aria-hidden="true" size={18} strokeWidth={2.1} />,
    blockquote: <Quote aria-hidden="true" size={17} strokeWidth={2.2} />,
    codeBlock: <Braces aria-hidden="true" size={17} strokeWidth={2.1} />,
    table: <Table aria-hidden="true" size={17} strokeWidth={2.1} />,
    details: <ChevronsDownUp aria-hidden="true" size={17} strokeWidth={2.1} />,
    horizontalRule: <Minus aria-hidden="true" size={18} strokeWidth={2.4} />,
  };
  const handlers: Record<MobileEditorToolbarActionId, (() => void) | undefined> = {
    undo: onUndo,
    redo: onRedo,
    image: onPickImage,
    bold: onToggleBold,
    heading1: onToggleHeading1,
    heading2: onToggleHeading2,
    heading3: onToggleHeading3,
    bulletList: onToggleBulletList,
    orderedList: onToggleOrderedList,
    taskList: onToggleTaskList,
    increaseListIndent: onIncreaseListIndent,
    decreaseListIndent: onDecreaseListIndent,
    blockquote: onToggleBlockquote,
    codeBlock: onToggleCodeBlock,
    table: onInsertTable,
    details: onToggleDetails,
    horizontalRule: onSetHorizontalRule,
  };
  const activeStates: Partial<Record<MobileEditorToolbarActionId, boolean>> = {
    bold: boldActive,
    heading1: heading1Active,
    heading2: heading2Active,
    heading3: heading3Active,
    bulletList: bulletListActive,
    orderedList: orderedListActive,
    taskList: taskListActive,
    blockquote: blockquoteActive,
    codeBlock: codeBlockActive,
    table: tableActive,
    details: detailsActive,
  };

  return (
    <div className="mobile-editor-tool-row">
      {MOBILE_EDITOR_TOOLBAR_ACTIONS.map(({ id }) => {
        const label = getMobileEditorToolbarActionLabel(id, locale);

        return (
          <button
            key={id}
            className="mobile-editor-tool-button"
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={activeStates[id]}
            disabled={disabled
              || (id === "undo" && !undoAvailable)
              || (id === "redo" && !redoAvailable)
              || (id === "increaseListIndent" && !increaseListIndentAvailable)
              || (id === "decreaseListIndent" && !decreaseListIndentAvailable)}
            onPointerDown={(event) => event.preventDefault()}
            onClick={handlers[id]}
          >
            {icons[id]}
          </button>
        );
      })}
    </div>
  );
};

export const MobileEditorNotebookButton = ({
  label,
  disabled,
  onOpen,
}: {
  label: string;
  disabled: boolean;
  onOpen: () => void;
}) => (
  <MobileEditorNotebookButtonInner label={label} disabled={disabled} onOpen={onOpen} />
);

const MobileEditorNotebookButtonInner = ({ label, disabled, onOpen }: { label: string; disabled: boolean; onOpen: () => void }) => {
  const { t } = useTranslation();

  return (
    <button className="mobile-editor-notebook-button" type="button" aria-label={t("editor.currentNotebook")} disabled={disabled} onClick={onOpen}>
      <span>{label}</span>
      <ChevronDown aria-hidden="true" size={14} strokeWidth={2.2} />
    </button>
  );
};

export const MobileEditorNotebookSheet = ({
  options,
  selectedNotebookId,
  updating,
  onClose,
  onSelect,
}: {
  options: NotebookMoveOption[];
  selectedNotebookId?: string;
  updating: boolean;
  onClose: () => void;
  onSelect: (notebookId: string) => void;
}) => (
  <MobileEditorNotebookSheetInner
    options={options}
    selectedNotebookId={selectedNotebookId}
    updating={updating}
    onClose={onClose}
    onSelect={onSelect}
  />
);

const MobileEditorNotebookSheetInner = ({
  options,
  selectedNotebookId,
  updating,
  onClose,
  onSelect,
}: {
  options: NotebookMoveOption[];
  selectedNotebookId?: string;
  updating: boolean;
  onClose: () => void;
  onSelect: (notebookId: string) => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="mobile-editor-sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="mobile-editor-notebook-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t("editor.currentNotebook")}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mobile-editor-notebook-sheet-handle" aria-hidden="true" />
        <div className="mobile-editor-notebook-sheet-header">
          <h2>{t("editor.currentNotebook")}</h2>
          <button type="button" onClick={onClose}>
            {t("editor.close")}
          </button>
        </div>
        <div className="mobile-editor-notebook-list">
          {options.map((notebook) => {
            const selected = notebook.id === selectedNotebookId;

            return (
              <button
                key={notebook.id}
                className="mobile-editor-notebook-option"
                type="button"
                aria-current={selected ? "page" : undefined}
                disabled={updating}
                style={{ paddingLeft: `${16 + notebook.depth * 18}px` }}
                onClick={() => onSelect(notebook.id)}
              >
                <span>{notebook.name}</span>
                {selected && <Check aria-hidden="true" size={16} strokeWidth={2.4} />}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export const MobileEditorFallback = ({ markdown }: { markdown: string }) => {
  const { t } = useTranslation();

  return (
    <details className="mobile-editor-fallback">
      <summary>{`${t("editor.noteBodyAria")} Markdown`}</summary>
      <pre>{markdown}</pre>
    </details>
  );
};
