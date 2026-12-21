import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { MemoDetail } from "@edgeever/shared/mobile-native";
import type {
  NoteImageCardWidth,
  NoteImageFontSize,
  NoteImageFontStyle,
  NoteImageTheme,
} from "@edgeever/shared/note-image-card";
import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { saveFileToAndroidDownloads } from "../../../modules/edgeever-downloads";
import { Alert } from "../../components/LocalizedText";
import type { LocalTiptapEditorRef } from "../../components/local-tiptap/types";
import { useMobileNoteImagePreferences } from "../../hooks/useMobileNoteImagePreferences";
import { formatMobileCopy, getMobileCatalog, localizeUntitledMemoTitle, type MobileLocale } from "../../lib/mobile-locale";
import { encodeMobileNoteImageFileUri } from "../../lib/mobile-note-image-export";

const IMAGE_EXPORT_TIMEOUT_MS = 60_000;

type MobileImageExportEvent =
  | { type: "chunk"; requestId: string; chunk: string }
  | { type: "font-status"; requestId: string; status: "loading" | "fallback" | "ready" }
  | { type: "fonts-ready"; requestId: string }
  | { type: "progress"; requestId: string; stage: "prepare" | "render" | "transfer"; elapsedMs?: number }
  | {
      type: "complete";
      fontFallback?: boolean;
      requestId: string;
      filename: string;
      mimeType: string;
      width?: number;
      height?: number;
      totalImages?: number;
      failedImages?: number;
    }
  | { type: "error"; requestId: string; message?: string };

export type MobilePreparedNoteImage = {
  fontFallback: boolean;
  failedImages: number;
  filename: string;
  height: number;
  mimeType: string;
  totalImages: number;
  uri: string;
  width: number;
};

export type ExportMemoImageOptions = {
  theme?: NoteImageTheme;
  fontStyle?: NoteImageFontStyle;
  fontSize?: NoteImageFontSize;
  cardWidth?: NoteImageCardWidth;
  showTitle?: boolean;
  showNotebook?: boolean;
  showTags?: boolean;
  showUpdatedAt?: boolean;
  showBranding?: boolean;
  intent?: "preview" | "share";
};

const decodeBase64Chunks = (chunks: string[]) => {
  const parts = chunks.map((chunk) => {
    const binary = atob(chunk);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  });
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
};

const getSavedImagePath = (destination: string) => {
  if (!destination.startsWith("content://com.android.externalstorage.documents/")) return null;
  const documentId = destination.match(/\/document\/([^?#]+)/)?.[1];
  if (!documentId) return null;
  try {
    const decoded = decodeURIComponent(documentId);
    const separator = decoded.indexOf(":");
    if (separator < 0) return null;
    const volume = decoded.slice(0, separator);
    const relativePath = decoded.slice(separator + 1).replace(/^\/+/, "");
    if (!relativePath) return null;
    return `${volume === "primary" ? "/storage/emulated/0" : `/storage/${volume}`}/${relativePath}`;
  } catch {
    return null;
  }
};

export function useMemoImageExport({
  imageShareFromList,
  memo,
  notebookName,
  onClose,
  resolvedLocale,
  setViewerGeneration,
  setViewerReady,
  viewerReady,
  viewerRef,
  visible,
}: {
  imageShareFromList: boolean;
  memo: MemoDetail | null;
  notebookName: string;
  onClose: () => void;
  resolvedLocale: MobileLocale;
  setViewerGeneration: Dispatch<SetStateAction<number>>;
  setViewerReady: Dispatch<SetStateAction<boolean>>;
  viewerReady: boolean;
  viewerRef: MutableRefObject<LocalTiptapEditorRef | null>;
  visible: boolean;
}) {
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [imageFontStatus, setImageFontStatus] = useState<"loading" | "fallback" | "ready">("ready");
  const imageFontRecoveryRef = useRef<{ requestId: string; ready: boolean; complete: boolean; retry: () => void } | null>(null);
  const [imageExportStage, setImageExportStage] = useState<"prepare" | "render" | "transfer">("prepare");
  const [imageShareOptionsOpen, setImageShareOptionsOpen] = useState(false);
  const [imageShareFontPickerOpen, setImageShareFontPickerOpen] = useState(false);
  const {
    preferences: imageSharePreferences,
    ready: imageSharePreferencesReady,
    setPreference: setImageSharePreference,
  } = useMobileNoteImagePreferences();
  const [preparedNoteImage, setPreparedNoteImage] = useState<MobilePreparedNoteImage | null>(null);
  const [imageSavePickerOpen, setImageSavePickerOpen] = useState(false);
  const [savedImagePath, setSavedImagePath] = useState<string | null>(null);
  const savedImageTipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const imageExportIntentRef = useRef<"preview" | "share">("share");
  const imageShareOpenedMemoRef = useRef<string | null>(null);
  const imageExportRequestRef = useRef<string | null>(null);
  const imageExportChunksRef = useRef<string[]>([]);
  const imageExportTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearImageExportTimeout = useCallback(() => {
    if (imageExportTimeoutRef.current !== null) {
      clearTimeout(imageExportTimeoutRef.current);
      imageExportTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => clearImageExportTimeout, [clearImageExportTimeout]);

  useEffect(() => {
    if (!visible) {
      setImageShareFontPickerOpen(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!imageShareFromList || !visible) {
      imageShareOpenedMemoRef.current = null;
      return;
    }
    if (!memo || !viewerReady || imageShareOpenedMemoRef.current === memo.id) return;
    imageShareOpenedMemoRef.current = memo.id;
    setImageShareOptionsOpen(true);
  }, [imageShareFromList, memo, viewerReady, visible]);

  useEffect(() => {
    imageFontRecoveryRef.current = null;
    clearImageExportTimeout();
    imageExportRequestRef.current = null;
    imageExportChunksRef.current = [];
    setIsExportingImage(false);
    setPreparedNoteImage(null);
  }, [memo?.id, clearImageExportTimeout]);

  useEffect(() => () => {
    if (savedImageTipTimerRef.current !== null) clearTimeout(savedImageTipTimerRef.current);
  }, []);

  useEffect(() => {
    if (visible) return;
    imageFontRecoveryRef.current = null;
    clearImageExportTimeout();
    imageExportRequestRef.current = null;
    imageExportChunksRef.current = [];
    setIsExportingImage(false);
    setImageShareOptionsOpen(false);
    setPreparedNoteImage(null);
    setSavedImagePath(null);
    if (savedImageTipTimerRef.current !== null) clearTimeout(savedImageTipTimerRef.current);
  }, [clearImageExportTimeout, visible]);

  const closeImageShareOptions = useCallback(() => {
    imageFontRecoveryRef.current = null;
    clearImageExportTimeout();
    imageExportRequestRef.current = null;
    imageExportChunksRef.current = [];
    setIsExportingImage(false);
    setImageShareFontPickerOpen(false);
    setImageShareOptionsOpen(false);
    if (imageShareFromList) onClose();
  }, [clearImageExportTimeout, imageShareFromList, onClose]);

  const closeImagePreview = useCallback(() => {
    imageFontRecoveryRef.current = null;
    clearImageExportTimeout();
    imageExportRequestRef.current = null;
    imageExportChunksRef.current = [];
    setIsExportingImage(false);
    setPreparedNoteImage(null);
    setImageShareOptionsOpen(false);
    if (imageShareFromList) {
      onClose();
    }
  }, [clearImageExportTimeout, imageShareFromList, onClose]);

  const failImageExport = useCallback((message?: string) => {
    clearImageExportTimeout();
    imageExportChunksRef.current = [];
    imageExportRequestRef.current = null;
    setIsExportingImage(false);
    if (imageShareFromList) setImageShareOptionsOpen(true);
    const localizedMessage = message === "NOTE_IMAGE_TOO_LONG"
      ? getMobileCatalog(resolvedLocale).mobile.imageShare.tooLong
      : message === "NOTE_IMAGE_RENDER_FAILED"
        ? getMobileCatalog(resolvedLocale).mobile.imageShare.renderFailed
        : message;
    Alert.alert(
      getMobileCatalog(resolvedLocale).mobile.imageShare.exportFailed,
      localizedMessage || getMobileCatalog(resolvedLocale).mobile.common.tryAgainLater,
    );
  }, [clearImageExportTimeout, imageShareFromList, resolvedLocale]);

  const handleImageExportEvent = useCallback(async (payloadJson: string) => {
    let event: MobileImageExportEvent;
    try {
      event = JSON.parse(payloadJson) as MobileImageExportEvent;
    } catch {
      return;
    }
    if (event.type === "fonts-ready") {
      const recovery = imageFontRecoveryRef.current;
      if (recovery?.requestId === event.requestId) {
        recovery.ready = true;
        if (recovery.complete) recovery.retry();
      }
      return;
    }
    if (!event.requestId || event.requestId !== imageExportRequestRef.current) return;
    if (event.type === "font-status") { setImageFontStatus(event.status); return; }
    if (event.type === "progress") {
      console.info(`[EdgeEverImageExport] ${event.stage}=${event.elapsedMs ?? 0}ms`);
      setImageExportStage(event.stage);
      return;
    }
    if (event.type === "chunk") {
      imageExportChunksRef.current.push(event.chunk);
      return;
    }
    if (event.type === "error") {
      failImageExport(event.message);
      return;
    }

    clearImageExportTimeout();
    try {
      // A fresh URI prevents Android's decoded-image cache from displaying an
      // earlier export when different notes share the same download filename.
      const directory = new Directory(Paths.cache, "edgeever-note-exports", event.requestId);
      if (!directory.exists) directory.create({ idempotent: true, intermediates: true });
      const file = new File(encodeMobileNoteImageFileUri(Paths.join(directory, event.filename)));
      if (file.exists) file.delete();
      file.create({ overwrite: true, intermediates: true });
      file.write(decodeBase64Chunks(imageExportChunksRef.current));
      const prepared: MobilePreparedNoteImage = {
        fontFallback: event.fontFallback === true,
        failedImages: event.failedImages ?? 0,
        filename: event.filename,
        height: event.height ?? 0,
        mimeType: event.mimeType,
        totalImages: event.totalImages ?? 0,
        uri: file.uri,
        width: event.width ?? 0,
      };
      if (imageExportIntentRef.current === "preview" || prepared.fontFallback) {
        setPreparedNoteImage(prepared);
      } else {
        setIsExportingImage(false);
        if (!(await Sharing.isAvailableAsync())) throw new Error(getMobileCatalog(resolvedLocale).mobile.common.sharingUnavailable);
        await Sharing.shareAsync(file.uri, {
          dialogTitle: event.filename,
          mimeType: event.mimeType,
        });
      }
    } catch (error) {
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.imageShare.exportFailed,
        error instanceof Error ? error.message : getMobileCatalog(resolvedLocale).mobile.common.tryAgainLater,
      );
    } finally {
      imageExportChunksRef.current = [];
      imageExportRequestRef.current = null;
      setIsExportingImage(false);
      const recovery = imageFontRecoveryRef.current;
      if (recovery?.requestId === event.requestId) {
        recovery.complete = event.fontFallback === true;
        if (recovery.complete && recovery.ready) setTimeout(() => {
          if (imageFontRecoveryRef.current === recovery) recovery.retry();
        }, 0);
      }
    }
  }, [clearImageExportTimeout, failImageExport, resolvedLocale]);

  const exportMemoImage = useCallback((
    format: "jpeg" | "png",
    options: ExportMemoImageOptions = {},
  ): void => {
    if (!memo || !viewerReady || isExportingImage || imageExportRequestRef.current !== null) return;
    const viewer = viewerRef.current;
    if (!viewer) {
      failImageExport(getMobileCatalog(resolvedLocale).mobile.imageShare.viewerNotReady);
      return;
    }
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    imageExportRequestRef.current = requestId;
    imageExportChunksRef.current = [];
    imageExportIntentRef.current = options.intent ?? "share";
    imageFontRecoveryRef.current = {
      requestId,
      ready: false,
      complete: false,
      retry: () => exportMemoImage(format, { ...options, intent: "preview" }),
    };
    setImageFontStatus("loading");
    setImageExportStage("prepare");
    setIsExportingImage(true);
    imageExportTimeoutRef.current = setTimeout(() => {
      if (imageExportRequestRef.current !== requestId) return;
      failImageExport(getMobileCatalog(resolvedLocale).mobile.imageShare.timedOut);
      setViewerReady(false);
      setViewerGeneration((generation) => generation + 1);
    }, IMAGE_EXPORT_TIMEOUT_MS);
    const request = JSON.stringify({
      requestId,
      format,
      title: localizeUntitledMemoTitle(memo.title, resolvedLocale),
      fallbackTitle: localizeUntitledMemoTitle(null, resolvedLocale),
      notebook: options.showNotebook === false ? "" : notebookName,
      tags: options.showTags === false ? [] : memo.tags,
      updatedAt: options.showUpdatedAt === false ? "" : new Date(memo.updatedAt).toLocaleString(resolvedLocale),
      theme: options.theme ?? "mint",
      fontStyle: options.fontStyle ?? "auto",
      fontSize: options.fontSize ?? "lg",
      cardWidth: options.cardWidth ?? "wide",
      showTitle: options.showTitle ?? false,
      showNotebook: options.showNotebook ?? false,
      showTags: options.showTags ?? false,
      showUpdatedAt: options.showUpdatedAt ?? true,
      branding: options.showBranding ?? true,
    });
    try {
      void Promise.resolve(viewer.exportImage(request)).catch((error: unknown) => {
        if (imageExportRequestRef.current === requestId) {
          failImageExport(error instanceof Error ? error.message : undefined);
        }
      });
    } catch (error) {
      failImageExport(error instanceof Error ? error.message : undefined);
    }
  }, [failImageExport, isExportingImage, memo, notebookName, resolvedLocale, setViewerGeneration, setViewerReady, viewerReady, viewerRef]);

  const sharePreparedNoteImage = useCallback(async (prepared: MobilePreparedNoteImage) => {
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error(getMobileCatalog(resolvedLocale).mobile.common.sharingUnavailable);
      await Sharing.shareAsync(prepared.uri, { dialogTitle: prepared.filename, mimeType: prepared.mimeType });
    } catch (shareError) {
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.memoDetail.shareFailed,
        shareError instanceof Error ? shareError.message : getMobileCatalog(resolvedLocale).mobile.common.tryAgainLater,
      );
    }
  }, [resolvedLocale]);

  const isSavingNoteImageRef = useRef(false);

  const savePreparedNoteImage = useCallback(async (prepared: MobilePreparedNoteImage) => {
    if (isSavingNoteImageRef.current) return;
    isSavingNoteImageRef.current = true;
    let destination: string | null = null;
    let savedPath: string | null = null;
    let openedSafPicker = false;
    try {
      if (Platform.OS === "android") {
        try {
          const saved = await saveFileToAndroidDownloads(prepared.uri, prepared.filename, prepared.mimeType);
          if (saved) {
            savedPath = saved.displayPath;
          }
        } catch (downloadsError) {
          console.warn("[EdgeEverDownloads] Note image MediaStore save failed, falling back to SAF:", downloadsError);
        }
      }

      if (!savedPath) {
        // The Android directory picker needs the preview Modal to finish dismissing first.
        openedSafPicker = true;
        setImageSavePickerOpen(true);
        await new Promise((resolve) => setTimeout(resolve, 120));
        const permission = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(
          FileSystem.StorageAccessFramework.getUriForDirectoryInRoot("Download"),
        );
        if (!permission.granted) return;
        destination = await FileSystem.StorageAccessFramework.createFileAsync(
          permission.directoryUri,
          prepared.filename.replace(/\.[^.]+$/, ""),
          prepared.mimeType,
        );
        const base64 = await new File(prepared.uri).base64();
        await FileSystem.StorageAccessFramework.writeAsStringAsync(destination, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        savedPath = getSavedImagePath(destination)
          ?? formatMobileCopy(getMobileCatalog(resolvedLocale).mobile.imageShare.selectedFolder, { filename: prepared.filename });
      }
    } catch (saveError) {
      if (destination) {
        await FileSystem.StorageAccessFramework.deleteAsync(destination, { idempotent: true }).catch(() => {});
      }
      const message = saveError instanceof Error ? saveError.message : "";
      const isUnwritableDirectory = /isn't writable|not writable|EACCES|Permission denied/i.test(message);
      Alert.alert(
        getMobileCatalog(resolvedLocale).mobile.imageShare.saveFailed,
        isUnwritableDirectory
          ? getMobileCatalog(resolvedLocale).mobile.imageShare.folderNotWritable
          : (message || getMobileCatalog(resolvedLocale).mobile.common.tryAgainLater),
      );
    } finally {
      if (openedSafPicker) {
        setImageSavePickerOpen(false);
      }
      isSavingNoteImageRef.current = false;
    }
    if (savedPath) {
      if (savedImageTipTimerRef.current !== null) clearTimeout(savedImageTipTimerRef.current);
      setSavedImagePath(savedPath);
      savedImageTipTimerRef.current = setTimeout(() => {
        setSavedImagePath(null);
        savedImageTipTimerRef.current = null;
      }, 4_000);
    }
  }, [resolvedLocale]);

  const retryFontExport = useCallback(() => {
    imageFontRecoveryRef.current?.retry();
  }, []);

  return {
    isExportingImage,
    imageFontStatus,
    imageExportStage,
    imageShareOptionsOpen,
    setImageShareOptionsOpen,
    imageShareFontPickerOpen,
    setImageShareFontPickerOpen,
    imageSharePreferences,
    imageSharePreferencesReady,
    setImageSharePreference,
    preparedNoteImage,
    imageSavePickerOpen,
    savedImagePath,
    closeImageShareOptions,
    closeImagePreview,
    handleImageExportEvent,
    exportMemoImage,
    sharePreparedNoteImage,
    savePreparedNoteImage,
    retryFontExport,
  };
}
