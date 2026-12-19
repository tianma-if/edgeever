import { useCallback, useEffect, useRef, useState } from "react";

export type CopyFeedbackState = "idle" | "copied" | "error";

/**
 * Shared "copy, then flash a short confirmation" state for link rows and share dialogs.
 * By default a failure stays visible until the next copy or an explicit reset; pass
 * `resetOnError` for surfaces that used to clear both states on the same timer.
 */
export const useCopyFeedback = (
  resetAfterMs: number,
  { resetOnError = false }: { resetOnError?: boolean } = {},
) => {
  const [state, setState] = useState<CopyFeedbackState>("idle");
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const reset = useCallback(() => {
    clearTimer();
    setState("idle");
  }, [clearTimer]);

  const copy = useCallback(async (run: () => Promise<boolean>) => {
    const copied = await run();
    clearTimer();
    setState(copied ? "copied" : "error");
    if (copied || resetOnError) {
      timerRef.current = window.setTimeout(() => {
        setState("idle");
        timerRef.current = null;
      }, resetAfterMs);
    }
    return copied;
  }, [clearTimer, resetAfterMs, resetOnError]);

  return { state, copy, reset, set: setState };
};
