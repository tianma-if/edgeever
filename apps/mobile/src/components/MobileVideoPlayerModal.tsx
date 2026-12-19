import type { createMobileEdgeEverClient } from "@edgeever/client/mobile";
import { useVideoPlayer, VideoView, type VideoPlayerStatus } from "expo-video";
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  formatMobileResourceErrorMessage,
  type MobileResourceTarget,
} from "../lib/mobile-attachments";
import {
  resolveMobileVideoPlaybackSource,
  type MobileVideoPlaybackSource,
} from "../lib/mobile-video";
import { getMobileCatalog, useMobileLocale } from "../lib/mobile-locale";
import { MoreHorizontal, X } from "./icons";
import { Pressable, Text } from "./LocalizedText";

type VideoClient = Pick<
  ReturnType<typeof createMobileEdgeEverClient>,
  "getResourceBlob" | "getResourceMetadata"
>;

type MobileVideoPlayerModalProps = {
  baseUrl: string;
  client?: VideoClient | null;
  onClose: () => void;
  onOpenActions?: (target: MobileResourceTarget) => void;
  paused?: boolean;
  target: MobileResourceTarget | null;
  token?: string | null;
};

const copy = {
  "zh-CN": { close: "关闭", moreActions: "附件操作", retry: "重试", openActions: "更多操作" },
  "zh-TW": { close: "關閉", moreActions: "附件操作", retry: "重試", openActions: "更多操作" },
  "en-US": { close: "Close", moreActions: "Attachment actions", retry: "Retry", openActions: "More actions" },
  ja: { close: "閉じる", moreActions: "添付の操作", retry: "再試行", openActions: "その他の操作" },
  pl: { close: "Zamknij", moreActions: "Działania na załączniku", retry: "Ponów", openActions: "Więcej działań" },
  ru: { close: "Закрыть", moreActions: "Действия с вложением", retry: "Повторить", openActions: "Другие действия" },
  es: { close: "Cerrar", moreActions: "Acciones del archivo adjunto", retry: "Reintentar", openActions: "Más acciones" },
  de: { close: "Schließen", moreActions: "Anhang-Aktionen", retry: "Erneut versuchen", openActions: "Weitere Aktionen" },
  fr: { close: "Fermer", moreActions: "Actions sur la pièce jointe", retry: "Réessayer", openActions: "Plus d'actions" },
} as const;

const VideoPlaybackSurface = ({
  filename,
  onOpenActions,
  onRetry,
  paused,
  source,
}: {
  filename: string;
  onOpenActions?: () => void;
  onRetry: () => void;
  paused: boolean;
  source: MobileVideoPlaybackSource;
}) => {
  const { resolvedLocale } = useMobileLocale();
  const labels = copy[resolvedLocale];
  const catalog = getMobileCatalog(resolvedLocale);
  const [status, setStatus] = useState<VideoPlayerStatus>("loading");
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const player = useVideoPlayer(
    {
      uri: source.uri,
      ...(source.headers ? { headers: source.headers } : {}),
      metadata: { title: filename },
    },
    (instance) => {
      if (!paused) {
        instance.play();
      }
    },
  );

  useEffect(() => {
    setStatus(player.status);
    setPlaybackError(null);
    const subscription = player.addListener("statusChange", (event) => {
      setStatus(event.status);
      if (event.status === "error") {
        setPlaybackError(event.error?.message || catalog.videoPlayer.unavailable);
      } else {
        setPlaybackError(null);
      }
    });
    return () => {
      subscription.remove();
    };
  }, [catalog.videoPlayer.unavailable, player]);

  useEffect(() => {
    if (paused) {
      player.pause();
    }
  }, [paused, player]);

  if (status === "error") {
    return (
      <View style={styles.centerState}>
        <Text style={styles.errorText}>{catalog.videoPlayer.unavailable}</Text>
        {playbackError && playbackError !== catalog.videoPlayer.unavailable ? (
          <Text numberOfLines={3} style={styles.errorDetailText}>{playbackError}</Text>
        ) : null}
        <View style={styles.errorActions}>
          <Pressable onPress={onRetry} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>{labels.retry}</Text>
          </Pressable>
          {onOpenActions ? (
            <Pressable onPress={onOpenActions} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>{labels.openActions}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.playerWrap}>
      <VideoView
        accessibilityLabel={catalog.videoPlayer.label.replace("{{filename}}", filename)}
        contentFit="contain"
        fullscreenOptions={{ enable: true }}
        nativeControls
        player={player}
        style={styles.videoView}
      />
      {status === "loading" ? (
        <View pointerEvents="none" style={styles.loadingOverlay}>
          <ActivityIndicator color="#ffffff" size="large" />
        </View>
      ) : null}
    </View>
  );
};

export const MobileVideoPlayerModal = ({
  baseUrl,
  client,
  onClose,
  onOpenActions,
  paused = false,
  target,
  token,
}: MobileVideoPlayerModalProps) => {
  const { resolvedLocale } = useMobileLocale();
  const labels = copy[resolvedLocale];
  const [source, setSource] = useState<MobileVideoPlaybackSource | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!target) {
      setSource(null);
      setResolving(false);
      setResolveError(null);
      return;
    }

    let cancelled = false;
    setSource(null);
    setResolving(true);
    setResolveError(null);

    void resolveMobileVideoPlaybackSource(client, target, { baseUrl, token })
      .then((resolved) => {
        if (!cancelled) {
          setSource(resolved);
          setResolving(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setResolveError(formatMobileResourceErrorMessage(error));
          setResolving(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [baseUrl, client, retryToken, target, token]);

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      statusBarTranslucent
      visible={Boolean(target)}
    >
      <SafeAreaView edges={["top", "left", "right", "bottom"]} style={styles.backdrop}>
        <View style={styles.header}>
          <Pressable
            accessibilityLabel={labels.close}
            accessibilityRole="button"
            onPress={onClose}
            style={styles.headerButton}
          >
            <X color="#ffffff" size={22} />
          </Pressable>
          <Text numberOfLines={1} style={styles.title}>
            {target?.filename ?? ""}
          </Text>
          {target && onOpenActions ? (
            <Pressable
              accessibilityLabel={labels.moreActions}
              accessibilityRole="button"
              onPress={() => onOpenActions(target)}
              style={styles.headerButton}
            >
              <MoreHorizontal color="#ffffff" size={22} />
            </Pressable>
          ) : (
            <View style={styles.headerSpacer} />
          )}
        </View>

        <View style={styles.stage}>
          {resolving ? (
            <View style={styles.centerState}>
              <ActivityIndicator color="#ffffff" size="large" />
            </View>
          ) : resolveError ? (
            <View style={styles.centerState}>
              <Text style={styles.errorText}>{resolveError}</Text>
              <View style={styles.errorActions}>
                <Pressable onPress={() => setRetryToken((count) => count + 1)} style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>{labels.retry}</Text>
                </Pressable>
                {target && onOpenActions ? (
                  <Pressable onPress={() => onOpenActions(target)} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>{labels.openActions}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : target && source ? (
            <VideoPlaybackSurface
              key={`${target.resourceId}:${retryToken}:${source.uri}`}
              filename={target.filename}
              onOpenActions={onOpenActions ? () => onOpenActions(target) : undefined}
              onRetry={() => setRetryToken((count) => count + 1)}
              paused={paused}
              source={source}
            />
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "#000000",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#000000",
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  headerSpacer: {
    width: 40,
    height: 40,
  },
  title: {
    flex: 1,
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
  },
  stage: {
    flex: 1,
    backgroundColor: "#000000",
  },
  playerWrap: {
    flex: 1,
    position: "relative",
    backgroundColor: "#000000",
  },
  videoView: {
    flex: 1,
    width: "100%",
    height: "100%",
    backgroundColor: "#000000",
  },
  loadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 14,
  },
  errorText: {
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 22,
  },
  errorDetailText: {
    color: "#94a3b8",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
  },
  errorActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 4,
  },
  primaryButton: {
    minWidth: 96,
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
  },
  primaryButtonText: {
    color: "#0f172a",
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryButton: {
    minWidth: 96,
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.32)",
  },
  secondaryButtonText: {
    color: "#f8fafc",
    fontSize: 14,
    fontWeight: "600",
  },
});
