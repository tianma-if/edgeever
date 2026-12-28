import {
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File as ExpoFile } from "expo-file-system";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  MIN_AUDIO_RECORDING_DURATION_MS,
  createRecordedAudioUploadAsset,
  formatAudioRecordingDuration,
  getMobileAudioRecorderCopy,
} from "../lib/mobile-audio-recorder";
import type { MobileImageUploadAsset } from "../lib/mobile-image-upload";
import { useMobileLocale } from "../lib/mobile-locale";
import { resolveMobileThemeStyles, useMobileTheme } from "../lib/mobile-theme";
import { ActivityIndicator, Mic, Pause, Play, Square, X } from "./icons";
import { Pressable, Text } from "./LocalizedText";

type RecorderPhase = "preparing" | "recording" | "paused" | "finishing" | "error";

const deleteTempAudioFile = (uri: string | null | undefined) => {
  if (!uri) return;
  try {
    const file = new ExpoFile(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup of discarded temporary audio files.
  }
};

const AudioRecorderSession = ({
  onCancel,
  onComplete,
}: {
  onCancel: () => void;
  onComplete: (asset: MobileImageUploadAsset) => void;
}) => {
  const { resolvedLocale } = useMobileLocale();
  const { resolvedTheme } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => resolveMobileThemeStyles(baseStyles, resolvedTheme), [resolvedTheme]);
  const copy = getMobileAudioRecorderCopy(resolvedLocale);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);
  const [phase, setPhase] = useState<RecorderPhase>("preparing");
  const [notice, setNotice] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const settlingRef = useRef(false);
  const completedRef = useRef(false);
  const phaseRef = useRef<RecorderPhase>("preparing");
  phaseRef.current = phase;

  const startRecording = useCallback(async () => {
    setPhase("preparing");
    setNotice(null);
    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      if (!mountedRef.current || settlingRef.current) {
        return;
      }
      recorder.record();
      setPhase("recording");
    } catch (error) {
      if (!mountedRef.current) return;
      setPhase("error");
      setNotice(error instanceof Error && error.message ? error.message : copy.startFailed);
    }
  }, [copy.startFailed, recorder]);

  useEffect(() => {
    mountedRef.current = true;
    void startRecording();
    return () => {
      mountedRef.current = false;
      if (!completedRef.current && (phaseRef.current === "recording" || phaseRef.current === "paused")) {
        void recorder.stop().catch(() => undefined);
        deleteTempAudioFile(recorder.uri);
      }
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    };
  }, [recorder, startRecording]);

  const handleCancel = useCallback(async () => {
    if (settlingRef.current) return;
    settlingRef.current = true;
    try {
      if (phaseRef.current === "recording" || phaseRef.current === "paused") {
        await recorder.stop().catch(() => undefined);
      }
      deleteTempAudioFile(recorder.uri);
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    } finally {
      onCancel();
    }
  }, [onCancel, recorder]);

  const handleTogglePause = useCallback(() => {
    if (settlingRef.current) return;
    setNotice(null);
    if (phase === "recording") {
      recorder.pause();
      setPhase("paused");
    } else if (phase === "paused") {
      recorder.record();
      setPhase("recording");
    }
  }, [phase, recorder]);

  const handleFinish = useCallback(async () => {
    if (settlingRef.current || (phase !== "recording" && phase !== "paused")) {
      return;
    }
    if (recorderState.durationMillis < MIN_AUDIO_RECORDING_DURATION_MS) {
      setNotice(copy.tooShort);
      return;
    }
    settlingRef.current = true;
    setPhase("finishing");
    setNotice(null);
    try {
      await recorder.stop();
      const recordedUri = recorder.uri;
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      if (!recordedUri) {
        settlingRef.current = false;
        setPhase("error");
        setNotice(copy.finishFailed);
        return;
      }
      completedRef.current = true;
      onComplete(createRecordedAudioUploadAsset(recordedUri));
    } catch (error) {
      settlingRef.current = false;
      setPhase("error");
      setNotice(error instanceof Error && error.message ? error.message : copy.finishFailed);
    }
  }, [copy.finishFailed, copy.tooShort, onComplete, phase, recorder, recorderState.durationMillis]);

  const durationText = formatAudioRecordingDuration(recorderState.durationMillis);
  const statusLabel = phase === "preparing"
    ? copy.preparing
    : phase === "paused"
      ? copy.paused
      : phase === "recording" || phase === "finishing"
        ? copy.recording
        : copy.startFailed;

  const isActive = phase === "recording" || phase === "paused";

  return (
    <Pressable accessibilityLabel={copy.close} onPress={() => { void handleCancel(); }} style={styles.backdrop}>
      <Pressable
        accessibilityRole="none"
        onPress={(event) => event.stopPropagation()}
        style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]}
      >
        <View style={styles.handle} />
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text>
            <Text style={styles.subtitle}>{copy.subtitle}</Text>
          </View>
          <Pressable
            accessibilityLabel={copy.close}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => { void handleCancel(); }}
            style={styles.closeButton}
          >
            <X color="#64748b" size={19} />
          </Pressable>
        </View>

        <View style={styles.body}>
          <View style={styles.statusRow}>
            {phase === "preparing" || phase === "finishing" ? (
              <ActivityIndicator color="#2a3037" size="small" />
            ) : (
              <View style={[styles.statusDot, phase === "recording" ? styles.statusDotLive : styles.statusDotIdle]} />
            )}
            <Text style={styles.statusText}>{statusLabel}</Text>
          </View>

          <Text accessibilityLiveRegion="polite" style={styles.timer}>{durationText}</Text>

          {notice ? <Text style={styles.noticeText}>{notice}</Text> : null}

          <View style={styles.actions}>
            {phase === "error" ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => { void handleCancel(); }}
                  style={styles.secondaryButton}
                >
                  <Text style={styles.secondaryButtonText}>{copy.cancel}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => { void startRecording(); }}
                  style={styles.primaryButton}
                >
                  <Mic color="#ffffff" size={16} />
                  <Text style={styles.primaryButtonText}>{copy.retry}</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  disabled={!isActive}
                  onPress={handleTogglePause}
                  style={[styles.secondaryButton, !isActive && styles.buttonDisabled]}
                >
                  {phase === "paused" ? (
                    <Play color="#2a3037" size={16} />
                  ) : (
                    <Pause color="#2a3037" size={16} />
                  )}
                  <Text style={styles.secondaryButtonText}>
                    {phase === "paused" ? copy.resume : copy.pause}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={!isActive}
                  onPress={() => { void handleFinish(); }}
                  style={[styles.primaryButton, !isActive && styles.buttonDisabled]}
                >
                  <Square color="#ffffff" size={14} />
                  <Text style={styles.primaryButtonText}>{copy.finish}</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Pressable>
    </Pressable>
  );
};

export const MobileAudioRecorderModal = ({
  onCancel,
  onComplete,
  visible,
}: {
  onCancel: () => void;
  onComplete: (asset: MobileImageUploadAsset) => void;
  visible: boolean;
}) => (
  <Modal animationType="fade" onRequestClose={onCancel} transparent visible={visible}>
    {visible ? <AudioRecorderSession onCancel={onCancel} onComplete={onComplete} /> : null}
  </Modal>
);

const baseStyles = StyleSheet.create({
  backdrop: {
    backgroundColor: "rgba(15, 23, 42, 0.42)",
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    paddingBottom: 24,
  },
  handle: {
    alignSelf: "center",
    backgroundColor: "#cbd5e1",
    borderRadius: 999,
    height: 4,
    marginTop: 8,
    width: 42,
  },
  header: {
    alignItems: "center",
    borderBottomColor: "#e2e8f0",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  headerText: {
    flex: 1,
    paddingRight: 12,
  },
  title: {
    color: "#2a3037",
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 23,
  },
  subtitle: {
    color: "#64748b",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  closeButton: {
    alignItems: "center",
    borderRadius: 8,
    height: 38,
    justifyContent: "center",
    width: 38,
  },
  body: {
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  statusRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  statusDot: {
    borderRadius: 999,
    height: 8,
    width: 8,
  },
  statusDotLive: {
    backgroundColor: "#dc2626",
  },
  statusDotIdle: {
    backgroundColor: "#94a3b8",
  },
  statusText: {
    color: "#475569",
    fontSize: 14,
    fontWeight: "600",
  },
  timer: {
    color: "#2a3037",
    fontSize: 38,
    fontVariant: ["tabular-nums"],
    fontWeight: "700",
    letterSpacing: 1,
  },
  noticeText: {
    color: "#b91c1c",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 6,
    width: "100%",
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderColor: "#cbd5e1",
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: 14,
  },
  secondaryButtonText: {
    color: "#2a3037",
    fontSize: 15,
    fontWeight: "600",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: "#2a3037",
    borderRadius: 12,
    flex: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    minHeight: 46,
    paddingHorizontal: 14,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
  },
  buttonDisabled: {
    opacity: 0.45,
  },
});
