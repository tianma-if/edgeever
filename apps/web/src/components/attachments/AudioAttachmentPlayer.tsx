import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { pauseOtherMediaPlayers } from "./pause-other-media";

export const AUDIO_PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export type AudioPlaybackRate = (typeof AUDIO_PLAYBACK_RATES)[number];

export const nextAudioPlaybackRate = (current: AudioPlaybackRate): AudioPlaybackRate => {
  const index = AUDIO_PLAYBACK_RATES.indexOf(current);
  return AUDIO_PLAYBACK_RATES[(index + 1) % AUDIO_PLAYBACK_RATES.length] ?? 1;
};

export const AudioAttachmentPlayer = ({
  src,
  label,
  unavailableMessage,
  playbackRateLabel,
}: {
  src: string;
  label: string;
  unavailableMessage: string;
  playbackRateLabel?: (rate: number) => string;
}) => {
  const [failed, setFailed] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<AudioPlaybackRate>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const applyPlaybackRate = (element: HTMLAudioElement) => {
    if (element.playbackRate !== playbackRate) {
      element.playbackRate = playbackRate;
    }
  };

  const handlePlay = (event: SyntheticEvent<HTMLAudioElement>) => {
    applyPlaybackRate(event.currentTarget);
    pauseOtherMediaPlayers(event.currentTarget);
  };

  if (failed) {
    return (
      <span className="flex min-h-10 items-center px-3 text-sm text-slate-500" role="status">
        {unavailableMessage}
      </span>
    );
  }

  const rateAriaLabel = playbackRateLabel
    ? playbackRateLabel(playbackRate)
    : `Playback speed: ${playbackRate}x`;

  return (
    <span className="flex w-full items-center gap-2">
      <audio
        ref={audioRef}
        className="h-10 min-w-0 flex-1"
        controls
        controlsList="nodownload"
        data-edgeever-audio-player
        preload="metadata"
        src={src}
        aria-label={label}
        onLoadedMetadata={(event) => applyPlaybackRate(event.currentTarget)}
        onError={() => setFailed(true)}
        onPlay={handlePlay}
      />
      <ButtonTooltip title={rateAriaLabel}>
        <button
          type="button"
          data-edgeever-audio-speed
          aria-label={rateAriaLabel}
          className="inline-flex h-8 min-w-12 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-semibold tabular-nums text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
          onClick={() => setPlaybackRate((current) => nextAudioPlaybackRate(current))}
        >
          {playbackRate}x
        </button>
      </ButtonTooltip>
    </span>
  );
};
