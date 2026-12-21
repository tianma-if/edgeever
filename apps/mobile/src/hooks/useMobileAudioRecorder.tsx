import { AudioModule } from "expo-audio";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking } from "react-native";
import { Alert } from "../components/LocalizedText";
import { MobileAudioRecorderModal } from "../components/MobileAudioRecorderModal";
import { getMobileAudioRecorderCopy } from "../lib/mobile-audio-recorder";
import type { MobileImageUploadAsset } from "../lib/mobile-image-upload";
import { useMobileLocale } from "../lib/mobile-locale";

type RecordingResolver = (asset: MobileImageUploadAsset | null) => void;

export const useMobileAudioRecorder = () => {
  const { resolvedLocale } = useMobileLocale();
  const [recorderVisible, setRecorderVisible] = useState(false);
  const resolverRef = useRef<RecordingResolver | null>(null);

  const settleRecording = useCallback((asset: MobileImageUploadAsset | null) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setRecorderVisible(false);
    resolve?.(asset);
  }, []);

  useEffect(() => () => {
    resolverRef.current?.(null);
    resolverRef.current = null;
  }, []);

  const recordAudioAsset = useCallback(async (): Promise<MobileImageUploadAsset | null> => {
    const copy = getMobileAudioRecorderCopy(resolvedLocale);
    const current = await AudioModule.getRecordingPermissionsAsync();
    const permission = current.granted ? current : await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        copy.permissionTitle,
        permission.canAskAgain ? copy.permissionAskMessage : copy.permissionSettingsMessage,
        permission.canAskAgain
          ? [{ text: copy.confirm, style: "cancel" }]
          : [
              { text: copy.cancel, style: "cancel" },
              { text: copy.openSettings, onPress: () => void Linking.openSettings() },
            ],
      );
      return null;
    }

    return new Promise<MobileImageUploadAsset | null>((resolve) => {
      resolverRef.current?.(null);
      resolverRef.current = resolve;
      setRecorderVisible(true);
    });
  }, [resolvedLocale]);

  return {
    recordAudioAsset,
    audioRecorderModal: (
      <MobileAudioRecorderModal
        onCancel={() => settleRecording(null)}
        onComplete={settleRecording}
        visible={recorderVisible}
      />
    ),
  };
};
