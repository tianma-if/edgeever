import { useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  exportToBlob,
  exportToSvg,
  getNonDeletedElements,
  loadFromBlob,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import { copyImageBlobToClipboard } from "@/lib/clipboard";
import { downloadBlob } from "@/lib/infographic-image-export";
import {
  sanitizeFilename,
  type ExcalidrawApi,
  type WhiteboardSceneSnapshot,
} from "./whiteboard-scene-helpers";

export type UseWhiteboardImportExportOptions = {
  editable: boolean;
  title: string;
  excalidrawTheme: "light" | "dark";
  excalidrawApiRef: MutableRefObject<ExcalidrawApi | null>;
  getCurrentScene: () => WhiteboardSceneSnapshot | null;
  setSceneDirty: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setToast: Dispatch<SetStateAction<string>>;
  t: (key: string) => string;
};

export function useWhiteboardImportExport({
  editable,
  title,
  excalidrawTheme,
  excalidrawApiRef,
  getCurrentScene,
  setSceneDirty,
  setError,
  setToast,
  t,
}: UseWhiteboardImportExportOptions) {
  const [exporting, setExporting] = useState(false);

  const handleExportPng = async () => {
    const scene = getCurrentScene();
    const nonDeleted = scene ? getNonDeletedElements(scene.elements) : [];
    if (!scene || nonDeleted.length === 0) {
      setError(t("whiteboard.emptyCanvas"));
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const blob = await exportToBlob({
        elements: nonDeleted,
        appState: {
          ...scene.appState,
          exportWithDarkMode: excalidrawTheme === "dark",
          exportBackground: true,
        },
        files: scene.files,
        mimeType: "image/png",
      });
      downloadBlob(blob, `${sanitizeFilename(title, "whiteboard")}.png`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.error"));
    } finally {
      setExporting(false);
    }
  };

  const handleExportSvg = async () => {
    const scene = getCurrentScene();
    const nonDeleted = scene ? getNonDeletedElements(scene.elements) : [];
    if (!scene || nonDeleted.length === 0) {
      setError(t("whiteboard.emptyCanvas"));
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const svg = await exportToSvg({
        elements: nonDeleted,
        appState: {
          ...scene.appState,
          exportWithDarkMode: excalidrawTheme === "dark",
          exportBackground: true,
        },
        files: scene.files,
      });
      const serialized = new XMLSerializer().serializeToString(svg);
      downloadBlob(
        new Blob([serialized], { type: "image/svg+xml;charset=utf-8" }),
        `${sanitizeFilename(title, "whiteboard")}.svg`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.error"));
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcalidrawFile = () => {
    const scene = getCurrentScene();
    if (!scene) return;
    const json = serializeAsJSON(scene.elements, scene.appState, scene.files, "local");
    downloadBlob(
      new Blob([json], { type: "application/vnd.excalidraw+json" }),
      `${sanitizeFilename(title, "whiteboard")}.excalidraw`,
    );
  };

  const handleCopyImage = async () => {
    const scene = getCurrentScene();
    const nonDeleted = scene ? getNonDeletedElements(scene.elements) : [];
    if (!scene || nonDeleted.length === 0) {
      setError(t("whiteboard.emptyCanvas"));
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const blob = await exportToBlob({
        elements: nonDeleted,
        appState: {
          ...scene.appState,
          exportWithDarkMode: excalidrawTheme === "dark",
          exportBackground: true,
        },
        files: scene.files,
        mimeType: "image/png",
      });
      if (!(await copyImageBlobToClipboard(blob))) {
        throw new Error(t("whiteboard.copyFailed"));
      }
      setToast(t("whiteboard.copied"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.copyFailed"));
    } finally {
      setExporting(false);
    }
  };

  const handleImportFile = async (file: File) => {
    if (!editable) return;
    setError(null);
    try {
      const loaded = await loadFromBlob(file, null, null);
      const instance = excalidrawApiRef.current;
      if (instance) {
        if (loaded.files && Object.keys(loaded.files).length > 0) {
          instance.addFiles(Object.values(loaded.files));
        }
        instance.updateScene({
          elements: loaded.elements,
          appState: loaded.appState,
        });
        instance.scrollToContent(loaded.elements, { fitToContent: true });
      }
      setSceneDirty(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.loadError"));
    }
  };

  return {
    exporting,
    handleExportPng,
    handleExportSvg,
    handleExportExcalidrawFile,
    handleCopyImage,
    handleImportFile,
  };
}
