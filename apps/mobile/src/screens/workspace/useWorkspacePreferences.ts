import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  getRecentNotebookUpdate,
  getStartupNotebookTarget,
  resolveStartupNotebook,
  type Notebook,
  type StartupNotebookPreference,
} from "@edgeever/shared/mobile-native";
import {
  readMobileClipboardUrlDetectionEnabled,
  readMobileImageCompressionEnabled,
  readMobileMemoListDensity,
  readMobileShowDescendantNotes,
  readMobileStartupNotebookState,
  readMobileTapBodyToEdit,
  rememberMobileNotebook,
  saveMobileShowDescendantNotes,
  writeMobileClipboardUrlDetectionEnabled,
  writeMobileImageCompressionEnabled,
  writeMobileMemoListDensity,
  writeMobileStartupNotebookPreference,
  writeMobileTapBodyToEdit,
  type MobileMemoListDensity,
} from "../../lib/preferences";

export const ALL_NOTES_ID = "all";

export function useWorkspacePreferences({
  activeNotebook,
  activeNotebookId,
  dataScope,
  isInitialNotebookRefreshPending,
  memoView,
  notebooks,
  notebooksQueryIsError,
  notebooksQueryIsFetching,
  notebooksQueryIsSuccess,
  selectedTag,
  setActiveNotebookId,
}: {
  activeNotebook: Notebook | null;
  activeNotebookId: string;
  dataScope: string;
  isInitialNotebookRefreshPending: boolean;
  memoView: "notebook" | "trash";
  notebooks: Notebook[];
  notebooksQueryIsError: boolean;
  notebooksQueryIsFetching: boolean;
  notebooksQueryIsSuccess: boolean;
  selectedTag: string | null;
  setActiveNotebookId: Dispatch<SetStateAction<string>>;
}) {
  const [initialStartupNotebookState, setInitialStartupNotebookState] = useState<
    Awaited<ReturnType<typeof readMobileStartupNotebookState>> | null
  >(null);
  const [startupNotebookPreference, setStartupNotebookPreference] = useState<StartupNotebookPreference | null>(null);
  const [startupNotebookPending, setStartupNotebookPending] = useState(true);
  const [startupNotebookSaving, setStartupNotebookSaving] = useState(false);
  const [startupNotebookSaveFailed, setStartupNotebookSaveFailed] = useState(false);

  const [memoListDensity, setMemoListDensity] = useState<MobileMemoListDensity>("preview");
  const [imageCompressionEnabled, setImageCompressionEnabled] = useState(true);
  // Null until the stored value loads, so lists never flash the wrong notebook scope.
  const [showDescendantNotes, setShowDescendantNotes] = useState<boolean | null>(null);
  const [showDescendantNotesSaveFailed, setShowDescendantNotesSaveFailed] = useState(false);
  const [tapBodyToEditEnabled, setTapBodyToEditEnabled] = useState(false);
  const [clipboardUrlDetectionEnabled, setClipboardUrlDetectionEnabled] = useState(false);
  const [clipboardUrlDetectionLoaded, setClipboardUrlDetectionLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void readMobileStartupNotebookState(dataScope).then((state) => {
      if (!active) return;
      setInitialStartupNotebookState(state);
      setStartupNotebookPreference(state.preference);
    });
    return () => { active = false; };
  }, [dataScope]);

  const updateStartupNotebookPreference = async (preference: StartupNotebookPreference) => {
    setStartupNotebookSaving(true);
    try {
      await writeMobileStartupNotebookPreference(dataScope, preference);
      setStartupNotebookPreference(preference);
      setStartupNotebookSaveFailed(false);
    } catch {
      setStartupNotebookSaveFailed(true);
    } finally {
      setStartupNotebookSaving(false);
    }
  };

  useEffect(() => {
    if (!startupNotebookPending || !initialStartupNotebookState) return;
    if (activeNotebookId !== ALL_NOTES_ID || selectedTag || memoView !== "notebook") {
      setStartupNotebookPending(false);
      return;
    }
    const target = getStartupNotebookTarget(initialStartupNotebookState.preference, initialStartupNotebookState.recent);
    const catalog = notebooksQueryIsSuccess && !notebooksQueryIsFetching ? notebooks : undefined;
    const resolved = resolveStartupNotebook(target, catalog);
    // A target missing from the cached list may arrive with startup sync.
    if ((resolved === undefined || (target && resolved === null && isInitialNotebookRefreshPending)) && !notebooksQueryIsError) return;
    setActiveNotebookId(resolved ?? ALL_NOTES_ID);
    setStartupNotebookPending(false);
  }, [
    activeNotebookId,
    initialStartupNotebookState,
    isInitialNotebookRefreshPending,
    memoView,
    notebooks,
    notebooksQueryIsError,
    notebooksQueryIsFetching,
    notebooksQueryIsSuccess,
    selectedTag,
    setActiveNotebookId,
    startupNotebookPending,
  ]);

  useEffect(() => {
    if (notebooksQueryIsSuccess && !notebooksQueryIsFetching && activeNotebookId !== ALL_NOTES_ID && !activeNotebook) {
      setActiveNotebookId(ALL_NOTES_ID);
    }
    const recent = getRecentNotebookUpdate(memoView, selectedTag, activeNotebook);
    if (recent !== undefined) void rememberMobileNotebook(dataScope, recent);
  }, [activeNotebook, activeNotebookId, dataScope, memoView, notebooksQueryIsFetching, notebooksQueryIsSuccess, selectedTag, setActiveNotebookId]);

  useEffect(() => {
    let mounted = true;

    readMobileImageCompressionEnabled().then((enabled) => {
      if (mounted) {
        setImageCompressionEnabled(enabled);
      }
    });
    readMobileShowDescendantNotes().then((enabled) => {
      if (mounted) {
        setShowDescendantNotes(enabled);
      }
    });
    readMobileTapBodyToEdit().then((enabled) => {
      if (mounted) {
        setTapBodyToEditEnabled(enabled);
      }
    });
    readMobileMemoListDensity().then((density) => {
      if (mounted) {
        setMemoListDensity(density);
      }
    });
    readMobileClipboardUrlDetectionEnabled().then((enabled) => {
      if (mounted) {
        setClipboardUrlDetectionEnabled(enabled);
        setClipboardUrlDetectionLoaded(true);
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  const handleMemoListDensityChange = (density: MobileMemoListDensity) => {
    setMemoListDensity(density);
    void writeMobileMemoListDensity(density);
  };

  const handleImageCompressionChange = (enabled: boolean) => {
    setImageCompressionEnabled(enabled);
    void writeMobileImageCompressionEnabled(enabled);
  };

  const handleShowDescendantNotesChange = async (enabled: boolean) => {
    const result = await saveMobileShowDescendantNotes(enabled);
    setShowDescendantNotes(result.value);
    setShowDescendantNotesSaveFailed(!result.saved);
  };

  const handleTapBodyToEditChange = (enabled: boolean) => {
    setTapBodyToEditEnabled(enabled);
    void writeMobileTapBodyToEdit(enabled).catch(() => undefined);
  };

  const handleClipboardUrlDetectionChange = (enabled: boolean) => {
    setClipboardUrlDetectionEnabled(enabled);
    void writeMobileClipboardUrlDetectionEnabled(enabled).catch(() => undefined);
  };

  return {
    startupNotebookPreference,
    startupNotebookPending,
    setStartupNotebookPending,
    startupNotebookSaving,
    startupNotebookSaveFailed,
    updateStartupNotebookPreference,
    memoListDensity,
    imageCompressionEnabled,
    showDescendantNotes,
    showDescendantNotesSaveFailed,
    tapBodyToEditEnabled,
    clipboardUrlDetectionEnabled,
    clipboardUrlDetectionLoaded,
    handleMemoListDensityChange,
    handleImageCompressionChange,
    handleShowDescendantNotesChange,
    handleTapBodyToEditChange,
    handleClipboardUrlDetectionChange,
  };
}
