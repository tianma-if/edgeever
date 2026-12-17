import { useCallback, useEffect, useRef, useState } from "react";
import {
  MAX_VOICE_RECORDING_BYTES,
  MAX_VOICE_RECORDING_SECONDS,
  classifyVoiceRecordingError,
  readVoiceAutoTranscribePreference,
  resolveRecordingFileMetadata,
  selectVoiceRecorderFormat,
  writeVoiceAutoTranscribePreference,
  type VoiceRecorderFormat,
  type VoiceRecordingErrorCode,
} from "./voice-recorder";

export type VoiceRecorderStatus = "idle" | "recording" | "paused" | "saving" | "error";

export type VoiceRecordingNoticeCode =
  | "limitDurationReached"
  | "limitSizeReached"
  | "savedWithoutSpeechService"
  | "noteChangedDownloaded";

type UseEditorVoiceRecorderOptions = {
  memoId: string | undefined;
  canRecord: boolean;
  onSaveRecording: (
    file: File,
    context: { autoTranscribe: boolean; originMemoId: string },
  ) => Promise<{ notice?: VoiceRecordingNoticeCode | null } | void>;
};

export const useEditorVoiceRecorder = ({
  memoId,
  canRecord,
  onSaveRecording,
}: UseEditorVoiceRecorderOptions) => {
  const [status, setStatus] = useState<VoiceRecorderStatus>("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);
  const [canPause, setCanPause] = useState(false);
  const [autoTranscribe, setAutoTranscribeState] = useState(readVoiceAutoTranscribePreference);
  const [errorCode, setErrorCode] = useState<VoiceRecordingErrorCode | null>(null);
  const [noticeCode, setNoticeCode] = useState<VoiceRecordingNoticeCode | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const bytesRef = useRef(0);
  const preferredFormatRef = useRef<VoiceRecorderFormat | null>(null);
  const originMemoIdRef = useRef<string | null>(null);
  const accumulatedMsRef = useRef(0);
  const segmentStartMsRef = useRef<number | null>(null);
  const stopIntentRef = useRef<"save" | "cancel" | null>(null);
  const autoTranscribeRef = useRef(autoTranscribe);
  autoTranscribeRef.current = autoTranscribe;
  const onSaveRecordingRef = useRef(onSaveRecording);
  onSaveRecordingRef.current = onSaveRecording;

  const stopMediaTracks = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (!stream) return;
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped media tracks.
      }
    }
  }, []);

  const currentElapsedMs = useCallback(() => {
    const running = segmentStartMsRef.current !== null ? Math.max(0, Date.now() - segmentStartMsRef.current) : 0;
    return accumulatedMsRef.current + running;
  }, []);

  const setAutoTranscribe = useCallback((next: boolean) => {
    setAutoTranscribeState(next);
    autoTranscribeRef.current = next;
    writeVoiceAutoTranscribePreference(next);
  }, []);

  const clearFeedback = useCallback(() => {
    setErrorCode(null);
    setNoticeCode(null);
    setStatus((current) => (current === "error" ? "idle" : current));
  }, []);

  const finalizeRecorder = useCallback((intent: "save" | "cancel", limitNotice?: VoiceRecordingNoticeCode) => {
    const recorder = recorderRef.current;
    if (!recorder || stopIntentRef.current === "cancel") return;
    if (stopIntentRef.current === "save" && intent === "save") return;
    stopIntentRef.current = intent;
    if (limitNotice) setNoticeCode(limitNotice);

    if (segmentStartMsRef.current !== null) {
      accumulatedMsRef.current += Math.max(0, Date.now() - segmentStartMsRef.current);
      segmentStartMsRef.current = null;
    }

    if (intent === "save") {
      setStatus("saving");
    }

    try {
      if (recorder.state !== "inactive") {
        recorder.stop();
      } else {
        stopMediaTracks();
        recorderRef.current = null;
        setStatus("idle");
      }
    } catch {
      stopMediaTracks();
      recorderRef.current = null;
      chunksRef.current = [];
      bytesRef.current = 0;
      setStatus("idle");
    }
  }, [stopMediaTracks]);

  const stopAndSaveRecording = useCallback(() => {
    finalizeRecorder("save");
  }, [finalizeRecorder]);

  const cancelRecording = useCallback(() => {
    finalizeRecorder("cancel");
  }, [finalizeRecorder]);

  const pauseRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "recording" || typeof recorder.pause !== "function") return;
    try {
      recorder.pause();
      if (segmentStartMsRef.current !== null) {
        accumulatedMsRef.current += Math.max(0, Date.now() - segmentStartMsRef.current);
        segmentStartMsRef.current = null;
      }
      setElapsedSeconds(Math.floor(accumulatedMsRef.current / 1000));
      setStatus("paused");
    } catch {
      // Ignore pause errors on browsers with partial MediaRecorder support.
    }
  }, []);

  const resumeRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "paused" || typeof recorder.resume !== "function") return;
    try {
      recorder.resume();
      segmentStartMsRef.current = Date.now();
      setStatus("recording");
    } catch {
      // Ignore resume errors on browsers with partial MediaRecorder support.
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (!canRecord || !memoId) return;
    if (recorderRef.current || status === "recording" || status === "paused" || status === "saving") return;

    setErrorCode(null);
    setNoticeCode(null);

    if (
      typeof navigator === "undefined"
      || !navigator.mediaDevices?.getUserMedia
      || typeof MediaRecorder === "undefined"
    ) {
      setErrorCode("unsupported");
      setStatus("error");
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      setErrorCode(classifyVoiceRecordingError(error));
      setStatus("error");
      return;
    }

    const preferredFormat = selectVoiceRecorderFormat(
      typeof MediaRecorder.isTypeSupported === "function" ? MediaRecorder.isTypeSupported.bind(MediaRecorder) : undefined,
    );
    let recorder: MediaRecorder;
    try {
      recorder = preferredFormat
        ? new MediaRecorder(stream, { mimeType: preferredFormat.mimeType })
        : new MediaRecorder(stream);
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      setErrorCode(classifyVoiceRecordingError(error));
      setStatus("error");
      return;
    }

    streamRef.current = stream;
    recorderRef.current = recorder;
    preferredFormatRef.current = preferredFormat;
    originMemoIdRef.current = memoId;
    chunksRef.current = [];
    bytesRef.current = 0;
    accumulatedMsRef.current = 0;
    segmentStartMsRef.current = Date.now();
    stopIntentRef.current = null;

    setElapsedSeconds(0);
    setRecordedBytes(0);
    setCanPause(typeof recorder.pause === "function" && typeof recorder.resume === "function");
    setStatus("recording");

    for (const track of stream.getAudioTracks()) {
      track.addEventListener("ended", () => {
        if (recorderRef.current === recorder && stopIntentRef.current === null) {
          finalizeRecorder("save");
        }
      }, { once: true });
    }

    recorder.addEventListener("dataavailable", (event) => {
      if (!event.data || event.data.size <= 0) return;
      chunksRef.current.push(event.data);
      bytesRef.current += event.data.size;
      setRecordedBytes(bytesRef.current);
      if (bytesRef.current >= MAX_VOICE_RECORDING_BYTES && stopIntentRef.current === null) {
        finalizeRecorder("save", "limitSizeReached");
      }
    });

    recorder.addEventListener("error", () => {
      if (stopIntentRef.current === "cancel") return;
      stopMediaTracks();
      recorderRef.current = null;
      chunksRef.current = [];
      bytesRef.current = 0;
      setErrorCode("failed");
      setStatus("error");
    });

    recorder.addEventListener("stop", () => {
      const intent = stopIntentRef.current ?? "save";
      const capturedChunks = chunksRef.current;
      const originMemoId = originMemoIdRef.current;
      const format = preferredFormatRef.current;
      const mimeFromRecorder = recorder.mimeType;

      stopMediaTracks();
      recorderRef.current = null;
      chunksRef.current = [];
      bytesRef.current = 0;
      stopIntentRef.current = null;
      originMemoIdRef.current = null;

      if (intent === "cancel") {
        setElapsedSeconds(0);
        setRecordedBytes(0);
        setStatus("idle");
        return;
      }

      const metadata = resolveRecordingFileMetadata(mimeFromRecorder, format);
      const blob = new Blob(capturedChunks, { type: metadata.mimeType });
      if (blob.size <= 0 || !originMemoId) {
        setErrorCode("empty");
        setStatus("error");
        return;
      }

      const file = new File([blob], metadata.filename, { type: metadata.mimeType });
      void Promise.resolve(onSaveRecordingRef.current(file, {
        autoTranscribe: autoTranscribeRef.current,
        originMemoId,
      })).then((result) => {
        if (result?.notice) setNoticeCode(result.notice);
        setElapsedSeconds(0);
        setRecordedBytes(0);
        setStatus("idle");
      }).catch(() => {
        setErrorCode("failed");
        setStatus("error");
      });
    }, { once: true });

    try {
      recorder.start(1000);
    } catch (error) {
      stopMediaTracks();
      recorderRef.current = null;
      setErrorCode(classifyVoiceRecordingError(error));
      setStatus("error");
    }
  }, [canRecord, finalizeRecorder, memoId, status, stopMediaTracks]);

  useEffect(() => {
    if (status !== "recording") return;
    const timer = window.setInterval(() => {
      const nextSeconds = Math.floor(currentElapsedMs() / 1000);
      setElapsedSeconds(nextSeconds);
      if (nextSeconds >= MAX_VOICE_RECORDING_SECONDS) {
        finalizeRecorder("save", "limitDurationReached");
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [currentElapsedMs, finalizeRecorder, status]);

  useEffect(() => {
    if (status !== "recording" && status !== "paused" && status !== "saving") return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [status]);

  useEffect(() => () => {
    stopIntentRef.current = "cancel";
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    } catch {
      // Ignore cleanup errors on unmount.
    }
    stopMediaTracks();
    recorderRef.current = null;
  }, [stopMediaTracks]);

  return {
    status,
    elapsedSeconds,
    recordedBytes,
    canPause,
    autoTranscribe,
    setAutoTranscribe,
    errorCode,
    noticeCode,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopAndSaveRecording,
    cancelRecording,
    clearFeedback,
  };
};
