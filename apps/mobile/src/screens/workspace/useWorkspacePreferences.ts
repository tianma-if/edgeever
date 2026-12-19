import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  getRecentNotebookUpdate,
  getStartupNotebookTarget,
  resolveStartupNotebook,
  type Notebook,
  type StartupNotebookPreference,
} from "@edgeever/shared/mobile-native";
import {
  readMobileImageCompressionEnabled,
  readMobileMemoListDensity,
  readMobileShowDescendantNotes,
  readMobileStartupNotebookState,
  readMobileTapBodyToEdit,
  rememberMobileNotebook,
  saveMobileShowDescendantNotes,
  writeMobileImageCompressionEnabled,
  writeMobileMemoListDensity,
  writeMobileStartupNotebookPreference,
  writeMobileTapBodyToEdit,
  type MobileMemoListDensity,
} from "../../lib/preferences";
import type { MobileLocaleMode } from "../WorkspaceSettingsView";
import { isEnglishMobileLocale } from "../workspace-utils";

export const ALL_NOTES_ID = "all";

export function useWorkspacePreferences({
  activeNotebook,
  activeNotebookId,
  dataScope,
  isInitialNotebookRefreshPending,
  localePreference,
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
  localePreference: MobileLocaleMode;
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
  const autoSelectedDemoNotebookRef = useRef(false);

  const [memoListDensity, setMemoListDensity] = useState<MobileMemoListDensity>("preview");
  const [imageCompressionEnabled, setImageCompressionEnabled] = useState(true);
  // Null until the stored value loads, so lists never flash the wrong notebook scope.
  const [showDescendantNotes, setShowDescendantNotes] = useState<boolean | null>(null);
  const [showDescendantNotesSaveFailed, setShowDescendantNotesSaveFailed] = useState(false);
  const [tapBodyToEditEnabled, setTapBodyToEditEnabled] = useState(false);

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
    if (initialStartupNotebookState?.preference.mode !== "all") return;
    const english = isEnglishMobileLocale(localePreference);
    const notebookIdForSlug = (slug: string, fallbackId: string) =>
      notebooks.find((notebook) => notebook.slug === slug)?.id ?? fallbackId;
    const preferredNotebookId = notebookIdForSlug(
      english ? "feature-demos" : "demo-features",
      english ? "nb_demo_features_en" : "nb_demo_features",
    );
    const alternateNotebookId = notebookIdForSlug(
      english ? "demo-features" : "feature-demos",
      english ? "nb_demo_features" : "nb_demo_features_en",
    );

    if (!notebooks.some((notebook) => notebook.id === preferredNotebookId)) {
      return;
    }

    if (!autoSelectedDemoNotebookRef.current && activeNotebookId === ALL_NOTES_ID && !selectedTag) {
      autoSelectedDemoNotebookRef.current = true;
      setActiveNotebookId(preferredNotebookId);
      return;
    }

    if (activeNotebookId === alternateNotebookId) {
      setActiveNotebookId(preferredNotebookId);
    }
  }, [activeNotebookId, initialStartupNotebookState, localePreference, notebooks, selectedTag, setActiveNotebookId]);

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

  return {
    autoSelectedDemoNotebookRef,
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
    handleMemoListDensityChange,
    handleImageCompressionChange,
    handleShowDescendantNotesChange,
    handleTapBodyToEditChange,
  };
}
