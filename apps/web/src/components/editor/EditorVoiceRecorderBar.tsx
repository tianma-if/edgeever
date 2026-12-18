import { LoaderCircle, Mic, Pause, Play, Square, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { formatVoiceRecordingDuration, MAX_VOICE_RECORDING_SECONDS, type VoiceRecordingErrorCode } from "./voice-recorder";
import type { VoiceRecorderStatus, VoiceRecordingNoticeCode } from "./useEditorVoiceRecorder";

type EditorVoiceRecorderBarProps = {
  status: VoiceRecorderStatus;
  elapsedSeconds: number;
  canPause: boolean;
  autoTranscribe: boolean;
  errorCode: VoiceRecordingErrorCode | null;
  noticeCode: VoiceRecordingNoticeCode | null;
  onAutoTranscribeChange: (enabled: boolean) => void;
  onPause: () => void;
  onResume: () => void;
  onStopAndSave: () => void;
  onCancel: () => void;
  onDismissFeedback: () => void;
};

export const EditorVoiceRecorderBar = ({
  status,
  elapsedSeconds,
  canPause,
  autoTranscribe,
  errorCode,
  noticeCode,
  onAutoTranscribeChange,
  onPause,
  onResume,
  onStopAndSave,
  onCancel,
  onDismissFeedback,
}: EditorVoiceRecorderBarProps) => {
  const { t } = useTranslation();

  const isActive = status === "recording" || status === "paused" || status === "saving";
  if (!isActive && !errorCode && !noticeCode) return null;

  return (
    <div
      role={errorCode ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-xs",
        errorCode
          ? "border-rose-200 bg-rose-50/90 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
          : "border-slate-200 bg-slate-50/90 text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200",
      )}
    >
      {isActive ? (
        <>
          <div className="flex min-w-0 items-center gap-2.5">
            {status === "saving" ? (
              <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  "h-2.5 w-2.5 shrink-0 rounded-full",
                  status === "recording" ? "animate-pulse bg-rose-500" : "bg-amber-500",
                )}
              />
            )}
            <span className="font-medium">
              {status === "saving"
                ? t("voiceRecorder.saving")
                : status === "paused"
                  ? t("voiceRecorder.paused")
                  : t("voiceRecorder.recording")}
            </span>
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {formatVoiceRecordingDuration(elapsedSeconds)} / {formatVoiceRecordingDuration(MAX_VOICE_RECORDING_SECONDS)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 select-none text-slate-600 dark:text-slate-300">
              <Switch
                checked={autoTranscribe}
                disabled={status === "saving"}
                aria-label={t("voiceRecorder.autoTranscribeToggle")}
                onCheckedChange={onAutoTranscribeChange}
              />
              <span>{t("voiceRecorder.autoTranscribeToggle")}</span>
            </label>

            {canPause && status === "recording" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2 text-xs"
                onClick={onPause}
              >
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                {t("voiceRecorder.pause")}
              </Button>
            )}
            {canPause && status === "paused" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2 text-xs"
                onClick={onResume}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {t("voiceRecorder.resume")}
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs"
              disabled={status === "saving"}
              onClick={onStopAndSave}
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              {t("voiceRecorder.stopAndInsert")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
              disabled={status === "saving"}
              onClick={onCancel}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t("voiceRecorder.discard")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex min-w-0 items-center gap-2">
            <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {errorCode
                ? t(`voiceRecorder.errors.${errorCode}`)
                : noticeCode
                  ? t(`voiceRecorder.notices.${noticeCode}`)
                  : ""}
            </span>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-6 w-6 shrink-0"
            aria-label={t("common.close")}
            onClick={onDismissFeedback}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </>
      )}
    </div>
  );
};
