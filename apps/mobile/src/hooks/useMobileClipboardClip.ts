import { useCallback, useEffect, useRef, useState } from "react";
import * as Clipboard from "expo-clipboard";
import { AppState } from "react-native";
import { Alert } from "../components/LocalizedText";
import {
  classifyClipboardContent,
  enrichFallbackClipboardDraft,
  resolveForegroundClipboardCandidate,
} from "../lib/mobile-clipboard-clip";
import {
  buildMobileWebClipDraft,
  isWeChatArticleUrl,
  type MobileWebClipDraft,
  type MobileWebClipLocale,
} from "../lib/mobile-web-clip";
import type { MobileCreateMemoSeed } from "../lib/mobile-templates";
import {
  readMobileLastHandledClipboardUrl,
  writeMobileLastHandledClipboardUrl,
} from "../lib/preferences";

export function useMobileClipboardClip({
  activeView,
  canCreateMemo,
  clipboardUrlDetectionEnabled,
  clipboardUrlDetectionLoaded,
  createOpen,
  hasNotebooks,
  hasIncomingSharePayloads,
  memoView,
  onOpenClipDraft,
  onOpenCreateSeed,
  resolvedLocale,
  selectedMemoId,
  setIncomingClipCaptureUrl,
  setShareImportKind,
  shareImportKind,
}: {
  activeView: "notes" | "settings";
  canCreateMemo: boolean;
  clipboardUrlDetectionEnabled: boolean;
  clipboardUrlDetectionLoaded: boolean;
  createOpen: boolean;
  hasNotebooks: boolean;
  hasIncomingSharePayloads: boolean;
  memoView: "notebook" | "trash";
  onOpenClipDraft: (draft: MobileWebClipDraft) => void;
  onOpenCreateSeed: (seed: MobileCreateMemoSeed) => void;
  resolvedLocale: MobileWebClipLocale;
  selectedMemoId: string | null;
  setIncomingClipCaptureUrl: (url: string | null) => void;
  setShareImportKind: (kind: "article" | "wechat" | null) => void;
  shareImportKind: "article" | "wechat" | null;
}) {
  const [foregroundClipboardUrl, setForegroundClipboardUrl] = useState<string | null>(null);
  const [clipboardHistoryReady, setClipboardHistoryReady] = useState(false);
  const lastHandledClipboardUrlRef = useRef<string | null>(null);
  const initialClipboardCheckDoneRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const clipTaskRef = useRef<object | null>(null);

  useEffect(() => () => {
    clipTaskRef.current = null;
  }, []);

  useEffect(() => {
    let mounted = true;
    void readMobileLastHandledClipboardUrl().then((url) => {
      if (mounted) {
        lastHandledClipboardUrlRef.current = url;
        setClipboardHistoryReady(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const markClipboardUrlHandled = useCallback((url: string) => {
    lastHandledClipboardUrlRef.current = url;
    setForegroundClipboardUrl((current) => (current === url ? null : current));
    void writeMobileLastHandledClipboardUrl(url);
  }, []);

  const startClipboardWebClip = useCallback((sourceUrl: string, rawClipboardText?: string) => {
    const task = {};
    clipTaskRef.current = task;
    const isActive = () => clipTaskRef.current === task;
    setShareImportKind("article");
    if (isWeChatArticleUrl(sourceUrl)) {
      setIncomingClipCaptureUrl(sourceUrl);
      return;
    }
    void buildMobileWebClipDraft(sourceUrl, { locale: resolvedLocale })
      .then((draft) => {
        if (!isActive()) {
          return;
        }
        onOpenClipDraft(enrichFallbackClipboardDraft(draft, rawClipboardText, sourceUrl));
      })
      .catch(() => {
        if (isActive()) {
          Alert.alert("剪藏失败", "无法读取分享的网页，请稍后重试。");
        }
      })
      .finally(() => {
        if (isActive()) {
          clipTaskRef.current = null;
          setShareImportKind(null);
        }
      });
  }, [onOpenClipDraft, resolvedLocale, setIncomingClipCaptureUrl, setShareImportKind]);

  const handleClipDetectedClipboardUrl = useCallback((url: string) => {
    if (!hasNotebooks) {
      Alert.alert("无法保存剪藏", "请先在 EdgeEver 中创建一个笔记本。");
      return;
    }
    markClipboardUrlHandled(url);
    startClipboardWebClip(url);
  }, [hasNotebooks, markClipboardUrlHandled, startClipboardWebClip]);

  const handleDismissDetectedClipboardUrl = useCallback((url: string) => {
    markClipboardUrlHandled(url);
  }, [markClipboardUrlHandled]);

  const handleClipFromClipboard = useCallback(async () => {
    if (!hasNotebooks) {
      Alert.alert("无法保存剪藏", "请先在 EdgeEver 中创建一个笔记本。");
      return;
    }
    if (!canCreateMemo) {
      return;
    }
    let rawText = "";
    try {
      const hasString = await Clipboard.hasStringAsync();
      if (hasString) {
        rawText = await Clipboard.getStringAsync();
      }
    } catch {
      Alert.alert("无法读取剪贴板", "请检查系统剪贴板权限后再试。");
      return;
    }
    const classified = classifyClipboardContent(rawText);
    if (classified.kind === "empty") {
      Alert.alert("剪贴板为空", "请先复制网页链接或文本后再试。");
      return;
    }
    if (classified.kind === "url") {
      markClipboardUrlHandled(classified.url);
      startClipboardWebClip(classified.url, classified.rawText);
      return;
    }
    setForegroundClipboardUrl(null);
    onOpenCreateSeed(classified.seed);
  }, [canCreateMemo, hasNotebooks, markClipboardUrlHandled, onOpenCreateSeed, startClipboardWebClip]);

  const checkForegroundClipboard = useCallback(async () => {
    if (
      !clipboardUrlDetectionEnabled
      || !clipboardHistoryReady
      || activeView !== "notes"
      || memoView !== "notebook"
      || !canCreateMemo
      || createOpen
      || Boolean(selectedMemoId)
      || shareImportKind !== null
      || hasIncomingSharePayloads
    ) {
      return;
    }
    const candidate = await resolveForegroundClipboardCandidate({
      enabled: clipboardUrlDetectionEnabled,
      hasString: Clipboard.hasStringAsync,
      getString: Clipboard.getStringAsync,
      lastHandledUrl: lastHandledClipboardUrlRef.current,
    });
    if (candidate) {
      setForegroundClipboardUrl(candidate);
    }
  }, [
    activeView,
    canCreateMemo,
    clipboardHistoryReady,
    clipboardUrlDetectionEnabled,
    createOpen,
    hasIncomingSharePayloads,
    memoView,
    selectedMemoId,
    shareImportKind,
  ]);

  useEffect(() => {
    if (!clipboardUrlDetectionEnabled) {
      setForegroundClipboardUrl(null);
    }
  }, [clipboardUrlDetectionEnabled]);

  useEffect(() => {
    if (!clipboardUrlDetectionLoaded || !clipboardHistoryReady || initialClipboardCheckDoneRef.current) {
      return;
    }
    initialClipboardCheckDoneRef.current = true;
    if (clipboardUrlDetectionEnabled) {
      void checkForegroundClipboard();
    }
  }, [
    checkForegroundClipboard,
    clipboardHistoryReady,
    clipboardUrlDetectionEnabled,
    clipboardUrlDetectionLoaded,
  ]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if (prevState !== "active" && nextState === "active") {
        void checkForegroundClipboard();
      }
    });
    return () => subscription.remove();
  }, [checkForegroundClipboard]);

  return {
    foregroundClipboardUrl,
    handleClipDetectedClipboardUrl,
    handleClipFromClipboard,
    handleDismissDetectedClipboardUrl,
  };
}
