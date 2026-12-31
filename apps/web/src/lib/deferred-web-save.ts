import { SYNC_QUEUE_CHANGED_EVENT, SYNC_QUEUE_DEFERRED_EVENT } from "./sync-events";
import { DEFERRED_MEMO_SYNC_DELAY_MS } from "./workspace-refresh";

/** Browser timers can be frozen before IndexedDB commits. Keep the normal save
 * path (including revision checks and offline recovery), but run it at most
 * once when the tab is hidden, even if pagehide immediately follows. */
export function scheduleBeforeSuspend(callback: () => void, delay: number, host: Window = window) {
  let pending = true;
  const cancel = () => {
    pending = false;
    host.clearTimeout(timer);
    host.removeEventListener("pagehide", flush);
    host.document.removeEventListener("visibilitychange", onVisibility);
  };
  const flush = () => {
    if (!pending) return;
    cancel();
    callback();
  };
  const onVisibility = () => {
    if (host.document.visibilityState === "hidden") flush();
  };
  const timer = host.setTimeout(flush, delay);
  host.addEventListener("pagehide", flush);
  host.document.addEventListener("visibilitychange", onVisibility);
  // The local transaction may have finished after visibilitychange.
  onVisibility();
  return cancel;
}

export function bindDeferredMemoSync(runQueuedSync: () => Promise<void>, host: Window = window) {
  let cancel: (() => void) | undefined;
  // pagehide can precede visibilitychange and the IndexedDB commit.
  let pageHidden = false;
  const onPageHide = () => { pageHidden = true; };
  const onPageShow = () => { pageHidden = false; };
  let lastUpload = 0;
  let running = false;
  let dirty = false;
  let disposed = false;
  const flush = async () => {
    cancel?.();
    cancel = undefined;
    if (host.edgeeverDesktop?.isAvailable) return runQueuedSync();
    // A second local commit can arrive after the queue snapshot was taken.
    dirty = true;
    if (running) return;
    running = true;
    try {
      while (!disposed && dirty) {
        dirty = false;
        lastUpload = Date.now();
        await runQueuedSync().catch(() => {
          // The durable queue is retried on reconnect or the next edit.
        });
      }
    } finally {
      running = false;
    }
  };
  const scheduleDeferredSync = () => {
    cancel?.();
    if (host.edgeeverDesktop?.isAvailable) {
      const timer = host.setTimeout(flush, DEFERRED_MEMO_SYNC_DELAY_MS);
      cancel = () => host.clearTimeout(timer);
      return;
    }
    if (pageHidden) {
      void flush();
      return;
    }
    // Upload the first idle edit promptly, retaining the normal write
    // budget for repeated visible edits. Suspension bypasses the delay.
    const delay = Math.max(3_000, lastUpload + DEFERRED_MEMO_SYNC_DELAY_MS - Date.now());
    cancel = scheduleBeforeSuspend(flush, delay, host);
  };
  host.addEventListener("pagehide", onPageHide);
  host.addEventListener("pageshow", onPageShow);
  host.addEventListener(SYNC_QUEUE_CHANGED_EVENT, flush);
  host.addEventListener(SYNC_QUEUE_DEFERRED_EVENT, scheduleDeferredSync);
  return () => {
    disposed = true;
    cancel?.();
    host.removeEventListener("pagehide", onPageHide);
    host.removeEventListener("pageshow", onPageShow);
    host.removeEventListener(SYNC_QUEUE_CHANGED_EVENT, flush);
    host.removeEventListener(SYNC_QUEUE_DEFERRED_EVENT, scheduleDeferredSync);
  };
}
