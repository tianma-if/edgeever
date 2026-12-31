import type { ComponentProps } from "react";
import { Excalidraw, getNonDeletedElements } from "@excalidraw/excalidraw";
import { normalizeWhiteboardTexts } from "@edgeever/shared";

export type ExcalidrawComponentProps = ComponentProps<typeof Excalidraw>;
export type ExcalidrawChangeHandler = NonNullable<ExcalidrawComponentProps["onChange"]>;
export type ExcalidrawElements = Parameters<ExcalidrawChangeHandler>[0];
export type ExcalidrawAppState = Parameters<ExcalidrawChangeHandler>[1];
export type ExcalidrawFiles = Parameters<ExcalidrawChangeHandler>[2];
export type ExcalidrawApi = Parameters<NonNullable<ExcalidrawComponentProps["excalidrawAPI"]>>[0];
export type ExcalidrawInitialData = Awaited<
  Exclude<ExcalidrawComponentProps["initialData"], (() => unknown) | undefined>
>;

export type WhiteboardSceneSnapshot = {
  elements: ExcalidrawElements;
  appState: Partial<ExcalidrawAppState>;
  files: ExcalidrawFiles;
  fingerprint: string;
};

const EXCALIDRAW_LANG_MAP: Record<string, string> = {
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  "en-US": "en",
  en: "en",
  ja: "ja-JP",
  pl: "pl-PL",
  ru: "ru-RU",
  es: "es-ES",
  de: "de-DE",
  fr: "fr-FR",
};

export const resolveExcalidrawLangCode = (language: string) =>
  EXCALIDRAW_LANG_MAP[language] ?? EXCALIDRAW_LANG_MAP[language.split("-")[0] ?? ""] ?? "en";

export const computeSceneFingerprint = (
  elements: ExcalidrawElements,
  appState: Partial<ExcalidrawAppState>,
  files: ExcalidrawFiles,
) => {
  const nonDeleted = getNonDeletedElements(elements);
  const elementsDigest = elements
    .map(
      (element) =>
        `${element.id}:${element.version}:${element.versionNonce ?? ""}:${element.isDeleted ? 1 : 0}`,
    )
    .join("|");
  const fileIds = Object.keys(files)
    .sort()
    .map((id) => `${id}:${files[id]?.dataURL?.length ?? 0}`)
    .join(",");
  return `${nonDeleted.length}:${appState.viewBackgroundColor ?? ""}:${fileIds}:${elementsDigest}`;
};

export const buildWhiteboardSceneSnapshot = (
  elements: ExcalidrawElements,
  appState: Partial<ExcalidrawAppState>,
  files: ExcalidrawFiles,
): WhiteboardSceneSnapshot => ({
  elements,
  appState,
  files,
  fingerprint: computeSceneFingerprint(elements, appState, files),
});

export const toExcalidrawInitialScene = (
  elements: ExcalidrawElements,
  appState: Partial<ExcalidrawAppState>,
  files?: ExcalidrawFiles | null,
): ExcalidrawInitialData => ({
  elements,
  appState: { ...appState, theme: undefined },
  files: files ?? {},
  scrollToContent: true,
});

export const safeLocalStorage = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

export const DRAFT_UNSAVED_FINGERPRINT = "__draft_unsaved__";

export const extractWhiteboardTexts = (elements: ExcalidrawElements): string[] => {
  const texts: string[] = [];
  for (const element of getNonDeletedElements(elements)) {
    if (element.type === "text" && typeof element.text === "string" && element.text.trim()) {
      texts.push(element.text);
    }
  }
  return normalizeWhiteboardTexts(texts);
};

export const sanitizeFilename = (title: string, fallback: string) =>
  title.trim().replace(/[\\/:*?"<>|]/g, "_") || fallback;
