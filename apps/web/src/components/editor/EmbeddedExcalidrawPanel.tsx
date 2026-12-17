import "@excalidraw/excalidraw/index.css";
import {
  Excalidraw,
  exportToBlob,
  getNonDeletedElements,
  loadFromBlob,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import { normalizeWhiteboardTexts } from "@edgeever/shared";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { useAppearanceTheme } from "@/components/ThemeProvider";

type ExcalidrawComponentProps = ComponentProps<typeof Excalidraw>;
type ExcalidrawChangeHandler = NonNullable<ExcalidrawComponentProps["onChange"]>;
type ExcalidrawElements = Parameters<ExcalidrawChangeHandler>[0];
type ExcalidrawAppState = Parameters<ExcalidrawChangeHandler>[1];
type ExcalidrawFiles = Parameters<ExcalidrawChangeHandler>[2];
type ExcalidrawApi = Parameters<NonNullable<ExcalidrawComponentProps["excalidrawAPI"]>>[0];
type ExcalidrawInitialData = Awaited<
  Exclude<ExcalidrawComponentProps["initialData"], (() => unknown) | undefined>
>;

export type EmbeddedCanvasSnapshot = {
  sceneJson: string;
  previewPng: Blob | null;
  texts: string[];
  isEmpty: boolean;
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

const resolveExcalidrawLangCode = (language: string) =>
  EXCALIDRAW_LANG_MAP[language] ?? EXCALIDRAW_LANG_MAP[language.split("-")[0] ?? ""] ?? "en";

const extractTexts = (elements: ExcalidrawElements): string[] => {
  const texts: string[] = [];
  for (const element of getNonDeletedElements(elements)) {
    if (element.type === "text" && typeof element.text === "string" && element.text.trim()) {
      texts.push(element.text);
    }
  }
  return normalizeWhiteboardTexts(texts);
};

export type EmbeddedExcalidrawHandle = {
  captureSnapshot: () => Promise<EmbeddedCanvasSnapshot>;
};

export default function EmbeddedExcalidrawPanel({
  initialSceneBlob,
  height,
  onReady,
  onSceneDirty,
}: {
  initialSceneBlob: Blob | null;
  height: number;
  onReady: (handle: EmbeddedExcalidrawHandle | null) => void;
  onSceneDirty: () => void;
}) {
  const { i18n } = useTranslation();
  const { resolvedTheme } = useAppearanceTheme();
  const [initialData, setInitialData] = useState<ExcalidrawInitialData>(null);
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const apiRef = useRef<ExcalidrawApi | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const initialFingerprintRef = useRef<string | null>(null);
  const latestRef = useRef<{
    elements: ExcalidrawElements;
    appState: ExcalidrawAppState;
    files: ExcalidrawFiles;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setLoadFailed(null);
    initialFingerprintRef.current = null;
    latestRef.current = null;

    if (!initialSceneBlob) {
      setInitialData({
        elements: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {},
      });
      setReady(true);
      return;
    }

    void loadFromBlob(initialSceneBlob, null, null)
      .then((restored) => {
        if (cancelled) return;
        setInitialData({
          elements: restored.elements,
          appState: { ...restored.appState, theme: undefined },
          files: restored.files ?? {},
          scrollToContent: true,
        });
        setReady(true);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadFailed(error instanceof Error ? error.message : String(error));
        setReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [initialSceneBlob]);

  useEffect(() => {
    const handle: EmbeddedExcalidrawHandle = {
      captureSnapshot: async () => {
        const instance = apiRef.current;
        const elements = instance ? instance.getSceneElements() : latestRef.current?.elements ?? [];
        const appState = instance ? instance.getAppState() : latestRef.current?.appState ?? {};
        const files = instance ? instance.getFiles() : latestRef.current?.files ?? {};
        const nonDeleted = getNonDeletedElements(elements);
        const isEmpty = nonDeleted.length === 0 && Object.keys(files).length === 0;
        if (isEmpty) {
          return { sceneJson: "", previewPng: null, texts: [], isEmpty: true };
        }
        const sceneJson = serializeAsJSON(elements, appState, files, "local");
        const previewPng = await exportToBlob({
          elements: nonDeleted,
          appState: {
            ...appState,
            exportWithDarkMode: false,
            exportBackground: true,
          },
          files,
          mimeType: "image/png",
          maxWidthOrHeight: 2048,
        });
        return {
          sceneJson,
          previewPng,
          texts: extractTexts(elements),
          isEmpty: false,
        };
      },
    };
    onReady(handle);
    return () => onReady(null);
  }, [onReady]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    let raf = 0;
    const observer = new ResizeObserver(() => {
      if (raf) window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        apiRef.current?.refresh();
      });
    });
    observer.observe(host);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [ready]);

  const stopBubble = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
  };

  if (!ready) {
    return (
      <div className="flex items-center justify-center bg-white text-xs text-slate-500" style={{ height }} />
    );
  }

  if (loadFailed) {
    return (
      <div
        role="alert"
        className="flex items-center justify-center bg-rose-50 px-4 text-xs text-rose-700"
        style={{ height }}
      >
        {loadFailed}
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className="edgeever-embedded-excalidraw relative w-full overflow-hidden bg-white"
      style={{ height }}
      onKeyDown={stopBubble}
      onKeyUp={stopBubble}
      onKeyPress={stopBubble}
      onPaste={stopBubble}
      onCopy={stopBubble}
      onCut={stopBubble}
    >
      <Excalidraw
        excalidrawAPI={(api) => {
          apiRef.current = api;
        }}
        initialData={initialData}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        langCode={resolveExcalidrawLangCode(i18n.language)}
        onChange={(elements, appState, files) => {
          latestRef.current = { elements, appState, files };
          const nonDeleted = getNonDeletedElements(elements);
          const digest = `${nonDeleted.length}:${elements.map((el) => `${el.id}:${el.version}`).join(",")}:${Object.keys(files).length}`;
          if (initialFingerprintRef.current === null) {
            initialFingerprintRef.current = digest;
            return;
          }
          if (digest !== initialFingerprintRef.current) {
            onSceneDirty();
          }
        }}
        UIOptions={{
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            export: false,
          },
        }}
      />
    </div>
  );
}
