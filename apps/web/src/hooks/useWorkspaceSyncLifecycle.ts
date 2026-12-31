import { useEffect, useRef } from "react";
import { isBrowserOffline, verifyBrowserConnectivity } from "@/lib/network-status";
import { SYNC_QUEUE_DEFERRED_EVENT } from "@/lib/sync-events";
import { createClientUuid } from "@/lib/client-id";
import {
  BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS,
  claimBackgroundRefreshLease,
  createRefreshSingleFlight,
  DEFERRED_MEMO_SYNC_DELAY_MS,
  releaseBackgroundRefreshLease,
  type WorkspaceRefreshMode,
} from "@/lib/workspace-refresh";

type RefreshWorkspace = (mode: WorkspaceRefreshMode) => Promise<unknown>;

export const FAILED_SYNC_RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 300_000] as const;

export const useWorkspaceSyncLifecycle = ({
  failedSyncCount,
  autoRetryFailedSync = true,
  backgroundRefreshKey,
  refreshWorkspace,
  runQueuedSync,
  setOnline,
}: {
  failedSyncCount: number;
  autoRetryFailedSync?: boolean;
  backgroundRefreshKey: string;
  refreshWorkspace: RefreshWorkspace;
  runQueuedSync: () => Promise<void>;
  setOnline: (online: boolean) => void;
}) => {
  const deferredSyncTimerRef = useRef<number | null>(null);
  const runQueuedSyncRef = useRef(runQueuedSync);
  const refreshWorkspaceRef = useRef(refreshWorkspace);
  const backgroundRefreshOwnerRef = useRef(createClientUuid());

  useEffect(() => {
    refreshWorkspaceRef.current = refreshWorkspace;
  }, [refreshWorkspace]);

  useEffect(() => {
    runQueuedSyncRef.current = runQueuedSync;
  }, [runQueuedSync]);

  useEffect(() => {
    let active = true;
    const updateOnlineState = async () => {
      const online = await verifyBrowserConnectivity();
      if (!active) return;
      setOnline(online);
      if (online) {
        void refreshWorkspaceRef.current("manual").catch(() => {
          // Keep the local mirror available when reconnect sync fails.
        });
      }
    };

    window.addEventListener("online", updateOnlineState);
    window.addEventListener("offline", updateOnlineState);
    void updateOnlineState();
    return () => {
      active = false;
      window.removeEventListener("online", updateOnlineState);
      window.removeEventListener("offline", updateOnlineState);
    };
  }, [backgroundRefreshKey, setOnline]);

  useEffect(() => {
    const handleQueueChanged = () => {
      if (deferredSyncTimerRef.current !== null) {
        window.clearTimeout(deferredSyncTimerRef.current);
        deferredSyncTimerRef.current = null;
      }
      void runQueuedSync();
    };
    window.addEventListener("edgeever:sync-queue-changed", handleQueueChanged);
    return () => window.removeEventListener("edgeever:sync-queue-changed", handleQueueChanged);
  }, [runQueuedSync]);

  useEffect(() => {
    const scheduleDeferredSync = () => {
      if (deferredSyncTimerRef.current !== null) {
        window.clearTimeout(deferredSyncTimerRef.current);
        deferredSyncTimerRef.current = null;
      }
      deferredSyncTimerRef.current = window.setTimeout(() => {
        deferredSyncTimerRef.current = null;
        void runQueuedSyncRef.current();
      }, DEFERRED_MEMO_SYNC_DELAY_MS);
    };

    window.addEventListener(SYNC_QUEUE_DEFERRED_EVENT, scheduleDeferredSync);
    return () => {
      window.removeEventListener(SYNC_QUEUE_DEFERRED_EVENT, scheduleDeferredSync);
      if (deferredSyncTimerRef.current !== null) {
        window.clearTimeout(deferredSyncTimerRef.current);
        deferredSyncTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const leaseKey = `edgeever.background-refresh:${backgroundRefreshKey}`;
    const ownerId = backgroundRefreshOwnerRef.current;
    const runRefresh = createRefreshSingleFlight({
      refresh: () => refreshWorkspaceRef.current("background"),
    });
    const refreshVisibleWorkspace = () => {
      if (document.visibilityState === "hidden" || isBrowserOffline()) return;
      // Focus and visibility events remain immediate. Periodic refreshes use
      // a short cross-tab lease so multiple visible EdgeEver tabs do not all
      // poll D1 every five minutes.
      void runRefresh().catch(() => {
        // A later focus, visibility, or interval refresh will retry.
      });
    };

    const refreshLeaseOwner = () => {
      if (document.visibilityState === "hidden" || isBrowserOffline()) return;
      try {
        if (!claimBackgroundRefreshLease({ storage: window.localStorage, key: leaseKey, ownerId })) return;
      } catch {
        // Restricted storage environments still get normal single-tab sync.
      }
      refreshVisibleWorkspace();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        try {
          releaseBackgroundRefreshLease({ storage: window.localStorage, key: leaseKey, ownerId });
        } catch {
          // Ignore unavailable local storage.
        }
        return;
      }
      refreshVisibleWorkspace();
    };

    const intervalId = window.setInterval(refreshLeaseOwner, BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS);
    window.addEventListener("focus", refreshVisibleWorkspace);
    window.addEventListener("pageshow", refreshVisibleWorkspace);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshVisibleWorkspace);
      window.removeEventListener("pageshow", refreshVisibleWorkspace);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      try {
        releaseBackgroundRefreshLease({ storage: window.localStorage, key: leaseKey, ownerId });
      } catch {
        // Ignore unavailable local storage.
      }
    };
  }, [backgroundRefreshKey]);

  useEffect(() => {
    if (failedSyncCount === 0 || !autoRetryFailedSync) return;
    let cancelled = false;
    let attempt = 0;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (cancelled || attempt >= FAILED_SYNC_RETRY_DELAYS_MS.length) return;
      const delay = FAILED_SYNC_RETRY_DELAYS_MS[attempt]!;
      timerId = window.setTimeout(() => {
        timerId = null;
        if (cancelled) return;
        if (document.visibilityState === "hidden" || isBrowserOffline()) {
          // Pause automatic retries while hidden or offline; resume on next focus/online/visibility.
          return;
        }
        attempt += 1;
        void runQueuedSyncRef.current().finally(() => {
          scheduleNext();
        });
      }, delay);
    };

    const resumeWhenVisible = () => {
      if (cancelled || document.visibilityState === "hidden" || isBrowserOffline()) return;
      if (timerId === null && attempt < FAILED_SYNC_RETRY_DELAYS_MS.length) {
        scheduleNext();
      }
    };

    scheduleNext();
    document.addEventListener("visibilitychange", resumeWhenVisible);
    window.addEventListener("online", resumeWhenVisible);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", resumeWhenVisible);
      window.removeEventListener("online", resumeWhenVisible);
    };
  }, [failedSyncCount, autoRetryFailedSync]);
};
