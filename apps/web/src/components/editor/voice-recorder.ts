export const MAX_VOICE_RECORDING_SECONDS = 8 * 60 * 60;
export const MAX_VOICE_RECORDING_BYTES = 900 * 1024 * 1024;
export const VOICE_RECORDING_AUTO_TRANSCRIBE_STORAGE_KEY = "edgeever.voiceRecorder.autoTranscribe";

export type VoiceRecorderFormat = {
  mimeType: string;
  baseMimeType: string;
  extension: string;
};

const PREFERRED_VOICE_RECORDER_FORMATS: ReadonlyArray<VoiceRecorderFormat> = [
  { mimeType: "audio/webm;codecs=opus", baseMimeType: "audio/webm", extension: ".webm" },
  { mimeType: "audio/webm", baseMimeType: "audio/webm", extension: ".webm" },
  { mimeType: "audio/mp4;codecs=mp4a.40.2", baseMimeType: "audio/mp4", extension: ".m4a" },
  { mimeType: "audio/mp4", baseMimeType: "audio/mp4", extension: ".m4a" },
  { mimeType: "audio/ogg;codecs=opus", baseMimeType: "audio/ogg", extension: ".ogg" },
  { mimeType: "audio/ogg", baseMimeType: "audio/ogg", extension: ".ogg" },
];

export const selectVoiceRecorderFormat = (
  isTypeSupported?: (mimeType: string) => boolean,
): VoiceRecorderFormat | null => {
  if (typeof isTypeSupported !== "function") return null;
  for (const candidate of PREFERRED_VOICE_RECORDER_FORMATS) {
    try {
      if (isTypeSupported(candidate.mimeType)) return candidate;
    } catch {
      // Ignore malformed MIME probes on older browsers.
    }
  }
  return null;
};

const normalizeBaseMimeType = (mimeType: string | undefined | null) =>
  (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";

const extensionForAudioMimeType = (baseMimeType: string) => {
  if (baseMimeType === "audio/mp4" || baseMimeType === "audio/x-m4a" || baseMimeType === "audio/aac") return ".m4a";
  if (baseMimeType === "audio/ogg") return ".ogg";
  if (baseMimeType === "audio/wav" || baseMimeType === "audio/wave" || baseMimeType === "audio/x-wav") return ".wav";
  if (baseMimeType === "audio/mpeg" || baseMimeType === "audio/mp3") return ".mp3";
  return ".webm";
};

const padTwoDigits = (value: number) => String(value).padStart(2, "0");

export const createVoiceRecordingFilename = (extension: string, now = new Date()) => {
  const normalizedExtension = extension.startsWith(".") ? extension : `.${extension}`;
  const stamp = [
    now.getFullYear(),
    padTwoDigits(now.getMonth() + 1),
    padTwoDigits(now.getDate()),
  ].join("") + "-" + [
    padTwoDigits(now.getHours()),
    padTwoDigits(now.getMinutes()),
    padTwoDigits(now.getSeconds()),
  ].join("");
  return `recording-${stamp}${normalizedExtension}`;
};

export const resolveRecordingFileMetadata = (
  recorderMimeType: string | undefined | null,
  preferredFormat: VoiceRecorderFormat | null,
  now = new Date(),
): { filename: string; mimeType: string } => {
  const baseMime = normalizeBaseMimeType(recorderMimeType) || preferredFormat?.baseMimeType || "audio/webm";
  const extension = baseMime ? extensionForAudioMimeType(baseMime) : (preferredFormat?.extension ?? ".webm");
  return {
    filename: createVoiceRecordingFilename(extension, now),
    mimeType: baseMime,
  };
};

export const formatVoiceRecordingDuration = (totalSeconds: number) => {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  if (hours > 0) {
    return `${padTwoDigits(hours)}:${padTwoDigits(minutes)}:${padTwoDigits(seconds)}`;
  }
  return `${padTwoDigits(minutes)}:${padTwoDigits(seconds)}`;
};

export const readVoiceAutoTranscribePreference = (): boolean => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return true;
    const raw = window.localStorage.getItem(VOICE_RECORDING_AUTO_TRANSCRIBE_STORAGE_KEY);
    return raw !== "false";
  } catch {
    return true;
  }
};

export const writeVoiceAutoTranscribePreference = (enabled: boolean): void => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(VOICE_RECORDING_AUTO_TRANSCRIBE_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage write errors in restricted browsing modes.
  }
};

export type VoiceRecordingErrorCode =
  | "unsupported"
  | "permissionDenied"
  | "deviceNotFound"
  | "deviceInUse"
  | "empty"
  | "failed";

export const classifyVoiceRecordingError = (error: unknown): VoiceRecordingErrorCode => {
  const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return "permissionDenied";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "deviceNotFound";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "deviceInUse";
  }
  if (name === "NotSupportedError") {
    return "unsupported";
  }
  return "failed";
};

export const downloadVoiceRecordingFallback = (file: File): void => {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return;
  }
  const objectUrl = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = file.name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
};
