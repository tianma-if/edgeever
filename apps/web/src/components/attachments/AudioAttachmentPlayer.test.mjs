import { afterEach, describe, expect, test } from "bun:test";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { restoreTestGlobal } from "../../lib/restore-test-global.mjs";
import { AudioAttachmentPlayer, AUDIO_PLAYBACK_RATES, nextAudioPlaybackRate } from "./AudioAttachmentPlayer.tsx";

describe("AudioAttachmentPlayer", () => {
  const globals = ["window", "document", "IS_REACT_ACT_ENVIRONMENT"];
  let root = null;

  afterEach(() => {
    if (root) {
      act(() => root.unmount());
      root = null;
    }
    for (const key of globals) restoreTestGlobal(key);
  });

  test("uses the native streaming player without eagerly downloading the file", () => {
    const markup = renderToStaticMarkup(createElement(AudioAttachmentPlayer, {
      src: "/api/v1/resources/audio-1/blob",
      label: "interview.flac",
      unavailableMessage: "Unavailable",
    }));

    expect(markup).toContain("<audio");
    expect(markup).toContain('preload="metadata"');
    expect(markup).toContain('src="/api/v1/resources/audio-1/blob"');
    expect(markup).toContain('aria-label="interview.flac"');
    expect(markup).toContain("data-edgeever-audio-player");
    expect(markup).toContain("data-edgeever-audio-speed");
    expect(markup).toContain("1x");
  });

  test("cycles playback speeds and updates audio.playbackRate", async () => {
    expect(AUDIO_PLAYBACK_RATES.map((rate) => nextAudioPlaybackRate(rate))).toEqual([1, 1.25, 1.5, 2, 0.75]);

    const { window } = parseHTML("<!DOCTYPE html><html><body><div id='root'></div></body></html>");
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    const container = window.document.getElementById("root");
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(AudioAttachmentPlayer, {
        src: "/api/v1/resources/audio-1/blob",
        label: "podcast.mp3",
        unavailableMessage: "Unavailable",
        playbackRateLabel: (rate) => `播放倍速：${rate}x`,
      }));
    });

    const audio = container.querySelector("audio");
    const button = container.querySelector("[data-edgeever-audio-speed]");
    expect(audio.playbackRate).toBe(1);
    expect(button.textContent).toBe("1x");
    expect(button.getAttribute("aria-label")).toBe("播放倍速：1x");

    await act(async () => {
      button.dispatchEvent(new window.Event("click", { bubbles: true }));
    });
    expect(button.textContent).toBe("1.25x");
    expect(audio.playbackRate).toBe(1.25);

    await act(async () => {
      button.dispatchEvent(new window.Event("click", { bubbles: true }));
      button.dispatchEvent(new window.Event("click", { bubbles: true }));
      button.dispatchEvent(new window.Event("click", { bubbles: true }));
    });
    expect(button.textContent).toBe("0.75x");
    expect(audio.playbackRate).toBe(0.75);
  });
});
