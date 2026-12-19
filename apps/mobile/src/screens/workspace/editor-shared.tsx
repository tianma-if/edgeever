import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { UseMutationResult } from "@tanstack/react-query";
import { File as ExpoFile } from "expo-file-system";
import { Platform, View } from "react-native";
import {
  DEFAULT_MEMO_TITLE,
  createExcerpt,
  docToText,
  type MemoDetail,
  type Notebook,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import { ActivityIndicator, RotateCcw } from "../../components/icons";
import { Alert, Pressable, Text } from "../../components/LocalizedText";
import type { LocalTiptapEditorRef } from "../../components/local-tiptap/types";
import { showEdgeEverKeyboard } from "../../../modules/edgeever-keyboard";
import { formatMobileCopy, getMobileCatalog, useMobileLocale, type MobileLocale } from "../../lib/mobile-locale";
import type { ProtectedResourceLoadFailure } from "../../lib/mobile-protected-resources";
import { safeDomCall } from "../../lib/safe-dom-call";
import type { useSession } from "../../lib/session";
import type { MobileCreateMemoSeed } from "../../lib/mobile-templates";
import type { MobileSharedImage, MobileWebClipDraft } from "../../lib/mobile-web-clip";
import type { MobileMemoUpdatePayload } from "../workspace-memo-cache";
import { styles } from "../workspace-styles";

export type CreateMemoModalProps = {
  baseUrl: string;
  client?: ReturnType<typeof useSession>["client"];
  dataScope: string;
  defaultNotebookId: string;
  finishForIncomingShare?: boolean;
  imageCompressionEnabled: boolean;
  initialDraft?: MobileCreateMemoSeed | MobileWebClipDraft | null;
  initialSharedImages?: MobileSharedImage[];
  notebooks: Notebook[];
  onCreated: (memo: MemoDetail) => void;
  onDismiss: () => void;
  onQueued: () => void | Promise<void>;
  syncQueueScope: string;
  updateMutation?: MobileMemoUpdateMutation;
};

export function useCreateMemoKeyboardFocus(editorRef: MutableRefObject<LocalTiptapEditorRef | null>) {
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyboardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearFocusTimers = useCallback(() => {
    if (focusTimerRef.current !== null) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (keyboardTimerRef.current !== null) {
      clearTimeout(keyboardTimerRef.current);
      keyboardTimerRef.current = null;
    }
  }, []);

  const scheduleBodyKeyboard = useCallback((delayMs = 160, focusEditor = true) => {
    clearFocusTimers();
    // Full-tree create only mounts the editor DomWebView, so native IME show is safe again.
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null;
      if (focusEditor) {
        safeDomCall(() => editorRef.current?.focusEnd());
      }
      if (Platform.OS === "android") {
        keyboardTimerRef.current = setTimeout(() => {
          keyboardTimerRef.current = null;
          showEdgeEverKeyboard();
        }, focusEditor ? 120 : 0);
      }
    }, delayMs);
  }, [clearFocusTimers, editorRef]);

  return { clearFocusTimers, scheduleBodyKeyboard };
}

export type MobileMemoUpdateMutation = UseMutationResult<
  MemoDetail,
  Error,
  { localOnly?: boolean; memo: MemoDetail; payload: MobileMemoUpdatePayload }
>;

export const buildLocalCreatedMemo = ({
  contentJson,
  contentMarkdown,
  notebookId,
  now,
  tags,
  title,
}: {
  contentJson: TiptapDoc;
  contentMarkdown: string;
  notebookId: string;
  now: string;
  tags: string[];
  title: string;
}): MemoDetail => {
  const temporaryId = `local:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
  const markdown = contentMarkdown.trim();
  const contentText = docToText(contentJson);
  return {
    id: temporaryId,
    notebookId,
    title: title.trim() || DEFAULT_MEMO_TITLE,
    excerpt: createExcerpt(contentText),
    tags,
    isPinned: false,
    isArchived: false,
    isDeleted: false,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    contentJson,
    contentMarkdown: markdown,
    contentText,
    contentHash: `local:${temporaryId}`,
    sourceMemoIds: [],
    mergeSourceCount: 0,
    mergedIntoMemoId: null,
  };
};

const MOBILE_EDITOR_STARTUP_TIMEOUT_MS = 10_000;

export const useMobileEditorStartupGuard = ({ active, ready }: { active: boolean; ready: boolean }) => {
  const [attempt, setAttempt] = useState(0);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!active || ready) {
      setTimedOut(false);
      return;
    }
    const timeout = setTimeout(() => setTimedOut(true), MOBILE_EDITOR_STARTUP_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [active, attempt, ready]);

  const restart = useCallback(() => {
    setTimedOut(false);
    setAttempt((current) => current + 1);
  }, []);

  return { attempt, restart, timedOut };
};

export const MobileEditorStartupOverlay = ({
  onRetry,
  timedOut,
}: {
  onRetry: () => void;
  timedOut: boolean;
}) => {
  const { translate } = useMobileLocale();
  return (
    <View accessibilityLiveRegion="polite" style={styles.richEditorLoading}>
      {!timedOut ? <ActivityIndicator color="#16a06e" size="large" /> : null}
      <Text style={styles.richEditorLoadingTitle}>
        {translate(timedOut ? "编辑器启动时间过长" : "正在启动编辑器")}
      </Text>
      <Text style={styles.mutedText}>
        {translate(timedOut
          ? "本地编辑器未能及时启动，可以重试或返回，当前草稿不会丢失。"
          : "正在准备本地编辑器，笔记内容是安全的。")}
      </Text>
      {timedOut ? (
        <Pressable
          accessibilityLabel={translate("重试")}
          accessibilityRole="button"
          onPress={onRetry}
          style={styles.actionButton}
        >
          <RotateCcw color="#0f172a" size={16} />
          <Text style={styles.actionButtonText}>{translate("重试")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

export const resolveEditableMemoTitle = (title?: string | null) => {
  const trimmedTitle = title?.trim() ?? "";
  return trimmedTitle === DEFAULT_MEMO_TITLE ? "" : trimmedTitle;
};

export const alertProtectedImageLoadFailure = (
  locale: MobileLocale,
  failure: ProtectedResourceLoadFailure,
) => {
  const statusLabel = failure.status != null
    ? String(failure.status)
    : getMobileCatalog(locale).mobile.common.networkError;
  Alert.alert(
    getMobileCatalog(locale).mobile.common.imageLoadFailed,
    formatMobileCopy(getMobileCatalog(locale).mobile.common.noteImageLoadFailed, { status: statusLabel }),
  );
};

export const createMobileImageUploadId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export const createLocalImagePreviewDataUrl = async (asset: { mimeType?: string | null; uri: string }) => {
  const file = new ExpoFile(asset.uri);
  const mimeType = asset.mimeType || file.type || "application/octet-stream";
  return `data:${mimeType};base64,${await file.base64()}`;
};
