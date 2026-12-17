import { describe, expect, test } from "bun:test";
import {
  MAX_VOICE_RECORDING_BYTES,
  MAX_VOICE_RECORDING_SECONDS,
  classifyVoiceRecordingError,
  createVoiceRecordingFilename,
  formatVoiceRecordingDuration,
  resolveRecordingFileMetadata,
  selectVoiceRecorderFormat,
} from "./voice-recorder.ts";

describe("voice recorder helpers", () => {
  test("selects WebM/Opus ahead of MP4/M4A and Ogg when supported", () => {
    expect(selectVoiceRecorderFormat((mime) => mime === "audio/webm;codecs=opus" || mime === "audio/mp4"))
      .toEqual({ mimeType: "audio/webm;codecs=opus", baseMimeType: "audio/webm", extension: ".webm" });
    expect(selectVoiceRecorderFormat((mime) => mime === "audio/mp4;codecs=mp4a.40.2"))
      .toEqual({ mimeType: "audio/mp4;codecs=mp4a.40.2", baseMimeType: "audio/mp4", extension: ".m4a" });
    expect(selectVoiceRecorderFormat(() => false)).toBeNull();
  });

  test("normalizes codec-qualified MIME types into clean attachment metadata", () => {
    const fixedDate = new Date(2026, 11, 17, 9, 5, 3);
    expect(createVoiceRecordingFilename(".webm", fixedDate)).toBe("recording-20261217-090503.webm");
    expect(resolveRecordingFileMetadata("audio/webm;codecs=opus", null, fixedDate)).toEqual({
      filename: "recording-20261217-090503.webm",
      mimeType: "audio/webm",
    });
    expect(resolveRecordingFileMetadata("", {
      mimeType: "audio/mp4;codecs=mp4a.40.2",
      baseMimeType: "audio/mp4",
      extension: ".m4a",
    }, fixedDate)).toEqual({
      filename: "recording-20261217-090503.m4a",
      mimeType: "audio/mp4",
    });
  });

  test("formats durations up to the 8-hour recording cap", () => {
    expect(MAX_VOICE_RECORDING_SECONDS).toBe(28_800);
    expect(MAX_VOICE_RECORDING_BYTES).toBe(900 * 1024 * 1024);
    expect(formatVoiceRecordingDuration(0)).toBe("00:00");
    expect(formatVoiceRecordingDuration(65)).toBe("01:05");
    expect(formatVoiceRecordingDuration(3661)).toBe("01:01:01");
    expect(formatVoiceRecordingDuration(MAX_VOICE_RECORDING_SECONDS)).toBe("08:00:00");
  });

  test("classifies common microphone DOMException errors", () => {
    expect(classifyVoiceRecordingError(Object.assign(new Error("denied"), { name: "NotAllowedError" }))).toBe("permissionDenied");
    expect(classifyVoiceRecordingError(Object.assign(new Error("missing"), { name: "NotFoundError" }))).toBe("deviceNotFound");
    expect(classifyVoiceRecordingError(Object.assign(new Error("busy"), { name: "NotReadableError" }))).toBe("deviceInUse");
    expect(classifyVoiceRecordingError(Object.assign(new Error("unsupported"), { name: "NotSupportedError" }))).toBe("unsupported");
    expect(classifyVoiceRecordingError(new Error("other"))).toBe("failed");
  });
});
