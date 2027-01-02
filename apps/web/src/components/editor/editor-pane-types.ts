import type { ReactNode } from "react";
import type { MemoDetail, Notebook, ResolvedNoteProse } from "@edgeever/shared";
import type {
  DesktopFocusWidth,
  MemoDocumentActionRequest,
  ShortcutSettings,
} from "@/lib/app-helpers";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import type { EdgeEverRepository } from "@/lib/repository";

export type EditorPaneProps = {
  onCreatePoster?: (memo: MemoDetail, text: string) => Promise<void>;
  memo: MemoDetail | null;
  repository: EdgeEverRepository;
  /** `instance|user` scope of this device's local data; keeps unapplied AI drafts (#652 PR B). */
  localDataScope: string;
  desktopFocusMode: boolean;
  onToggleDesktopFocusMode: () => void;
  desktopFocusWidth?: DesktopFocusWidth;
  onChangeDesktopFocusWidth?: (width: DesktopFocusWidth) => void;
  noteProse: ResolvedNoteProse;
  mobileDefaultEditMemoId: string | null;
  pendingInsertFiles?: { memoId: string; files: File[] } | null;
  onPendingInsertFilesConsumed?: () => void;
  preserveUnsavedContentFromMemoId?: string | null;
  saveBlocked?: boolean;
  isTrashView: boolean;
  notebooks: Notebook[];
  isLoading: boolean;
  contentSearchQuery?: string;
  imageCompressionEnabled: boolean;
  onBackToList: () => void;
  onSaved: (memo: MemoDetail) => Promise<void>;
  onDeleted: (memoId: string) => Promise<void>;
  onPermanentDeleted: (memoId: string) => Promise<void>;
  onRestored: (memoId: string) => Promise<void>;
  onMobileDefaultEditConsumed: () => void;
  onSaveAsTemplate: (memo: MemoDetail, name: string) => Promise<void>;
  onDuplicateMemo?: (memo: MemoDetail) => void;
  /** Desktop only: move this note to its own window. */
  onOpenInNewWindow?: (memoId: string) => void;
  /** Receives a function that saves pending edits and reports whether nothing is left unsaved. */
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  searchFocusToken: number;
  replaceFocusToken: number;
  aiAssistantOpenToken: number;
  saveAndSyncToken: number;
  readingProtectionToggleToken: number;
  readerModeToggleToken: number;
  editorModeToggleToken: number;
  outlineToggleToken: number;
  titleFocusToken?: number;
  bodyFocusToken?: number;
  shortcutSettings: ShortcutSettings;
  onSyncRequested: () => Promise<void>;
  documentActionRequest?: MemoDocumentActionRequest | null;
  onDocumentActionConsumed?: (requestId: number) => void;
  selectionActionBar?: ReactNode;
  rowTableLink?: { title: string; onOpen: () => void } | null;
  onOpenMemo?: (memoId: string, options?: { heading?: string | null }) => void;
  onOpenAiPrompts?: () => void;
  companionAvailable?: boolean;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  onOpenCompanionNote?: (id: string, notebookId: string, options?: { search?: string; heading?: string | null }) => void;
  pluginHost: EdgeEverPluginHost;
  pluginNavigationRequest?: { id: number; noteId: string; search?: string; heading?: string | null } | null;
  onOpenExecutionCenter: () => void;
  demoMode?: boolean;
  readOnly?: boolean;
  sharedOwnerLabel?: string | null;
  sharedNotebookName?: string | null;
};

export type RichEditorPaneProps = EditorPaneProps & {
  onRequestMobileNativeEdit?: () => void;
};
