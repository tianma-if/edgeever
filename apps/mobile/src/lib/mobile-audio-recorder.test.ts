import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { supportedLocales } from "@edgeever/shared/i18n/locales";
import {
  MOBILE_AUDIO_RECORDING_MIME_TYPE,
  MOBILE_AUDIO_RECORDER_COPY,
  createRecordedAudioUploadAsset,
  formatAudioRecordingDuration,
  formatAudioRecordingFilename,
  getMobileAudioRecorderActionLabel,
} from "./mobile-audio-recorder";

describe("mobile audio recorder helpers", () => {
  test("formats deterministic m4a filenames and mm:ss durations", () => {
    const timestamp = Date.UTC(2026, 11, 20, 13, 45, 9);
    expect(formatAudioRecordingFilename(timestamp)).toBe("recording-20261220T134509Z.m4a");
    expect(formatAudioRecordingDuration(-200)).toBe("00:00");
    expect(formatAudioRecordingDuration(950)).toBe("00:00");
    expect(formatAudioRecordingDuration(5_200)).toBe("00:05");
    expect(formatAudioRecordingDuration(65_000)).toBe("01:05");
    expect(formatAudioRecordingDuration(3_723_000)).toBe("62:03");
  });

  test("normalizes recorded audio asset with audio/mp4 mime type", () => {
    const timestamp = Date.UTC(2026, 11, 20, 14, 0, 0);
    expect(createRecordedAudioUploadAsset("file:///cache/rec.m4a", timestamp)).toEqual({
      uri: "file:///cache/rec.m4a",
      name: "recording-20261220T140000Z.m4a",
      mimeType: MOBILE_AUDIO_RECORDING_MIME_TYPE,
    });
  });

  test("ships non-empty audio recorder copy for every supported locale", () => {
    for (const locale of supportedLocales) {
      const copy = MOBILE_AUDIO_RECORDER_COPY[locale];
      expect(copy).toBeDefined();
      expect(getMobileAudioRecorderActionLabel(locale).length).toBeGreaterThan(0);
      for (const value of Object.values(copy)) {
        expect(value.trim().length).toBeGreaterThan(0);
      }
    }
  });

  test("enables expo-audio plugin without blocking RECORD_AUDIO via expo-image-picker", () => {
    const appJson = JSON.parse(
      readFileSync(resolve(import.meta.dir, "../../app.json"), "utf8"),
    ) as {
      expo: {
        plugins: Array<string | [string, Record<string, unknown>]>;
      };
    };

    const imagePicker = appJson.expo.plugins.find(
      (entry): entry is [string, Record<string, unknown>] =>
        Array.isArray(entry) && entry[0] === "expo-image-picker",
    );
    const expoAudio = appJson.expo.plugins.find(
      (entry): entry is [string, Record<string, unknown>] =>
        Array.isArray(entry) && entry[0] === "expo-audio",
    );

    expect(imagePicker?.[1]?.microphonePermission).not.toBe(false);
    expect(expoAudio).toBeDefined();
    expect(expoAudio?.[1]?.enableBackgroundPlayback).toBe(false);
    expect(expoAudio?.[1]?.enableBackgroundRecording).toBe(false);
  });
});
