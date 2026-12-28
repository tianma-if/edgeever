import { afterEach, describe, expect, test } from "bun:test";
import {
  BILLING_RETURN_WINDOW_MS,
  buildSessionEntitlementSignature,
  clearPendingCloudBillingReturn,
  CLOUD_ENTITLEMENT_CHANGED_EVENT,
  CLOUD_ENTITLEMENT_HEADER,
  createCloudEntitlementTracker,
  getPendingCloudBillingReturn,
  markCloudBillingReturnPending,
  observeCloudEntitlementResponse,
  resetCloudEntitlementTracker,
  startCloudBillingReturnListener,
  syncCloudEntitlementSessionSignature,
} from "./cloud-entitlement-sync.ts";

describe("cloud-entitlement-sync", () => {
  afterEach(() => {
    resetCloudEntitlementTracker();
    clearPendingCloudBillingReturn();
    syncCloudEntitlementSessionSignature(null);
  });

  test("detects entitlement header changes across normal API calls without re-triggering on /api/v1/auth/session", () => {
    const tracker = createCloudEntitlementTracker();

    // First observation records baseline without firing a refresh
    expect(
      tracker.observe({
        scope: "https://app.edgeever.app\0tok1",
        pathname: "/api/v1/auth/session",
        headerValue: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
      }),
    ).toEqual({
      changed: false,
      fingerprint: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
    });

    // Identical fingerprint on sync response does not fire
    expect(
      tracker.observe({
        scope: "https://app.edgeever.app\0tok1",
        pathname: "/api/v1/sync/changes",
        headerValue: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
      }),
    ).toEqual({
      changed: false,
      fingerprint: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
    });

    // Payment completed on another device -> next sync response carries new fingerprint
    expect(
      tracker.observe({
        scope: "https://app.edgeever.app\0tok1",
        pathname: "/api/v1/sync/changes",
        headerValue: "pro|0||10737418240|0|1|1",
      }),
    ).toEqual({
      changed: true,
      fingerprint: "pro|0||10737418240|0|1|1",
    });

    // Subsequent responses with the same upgraded fingerprint do not re-fire
    expect(
      tracker.observe({
        scope: "https://app.edgeever.app\0tok1",
        pathname: "/api/v1/memos",
        headerValue: "pro|0||10737418240|0|1|1",
      }),
    ).toEqual({
      changed: false,
      fingerprint: "pro|0||10737418240|0|1|1",
    });

    // A change observed directly on /api/v1/auth/session updates baseline without triggering another refetch
    expect(
      tracker.observe({
        scope: "https://app.edgeever.app\0tok1",
        pathname: "/api/v1/auth/session",
        headerValue: "ultra|0||107374182400|0|1|1",
      }),
    ).toEqual({
      changed: false,
      fingerprint: "ultra|0||107374182400|0|1|1",
    });

    // Switching account/session scope resets baseline cleanly
    expect(
      tracker.observe({
        scope: "https://app.edgeever.app\0tok2",
        pathname: "/api/v1/sync/changes",
        headerValue: "pro|1|2027-02-01T00:00:00.000Z|536870912|0|0|0",
      }),
    ).toEqual({
      changed: false,
      fingerprint: "pro|1|2027-02-01T00:00:00.000Z|536870912|0|0|0",
    });
  });

  test("dispatches browser event when observeCloudEntitlementResponse sees a changed header", () => {
    const events = [];
    const previousWindow = globalThis.window;
    globalThis.window = {
      dispatchEvent(event) {
        events.push(event);
        return true;
      },
    };
    try {
      observeCloudEntitlementResponse({
        scope: "https://app.edgeever.app\0tok",
        url: "https://app.edgeever.app/api/v1/auth/session",
        response: new Response(null, {
          headers: { [CLOUD_ENTITLEMENT_HEADER]: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0" },
        }),
      });
      expect(events).toHaveLength(0);

      observeCloudEntitlementResponse({
        scope: "https://app.edgeever.app\0tok",
        url: "https://app.edgeever.app/api/v1/sync/changes?since=12",
        response: new Response(null, {
          headers: { [CLOUD_ENTITLEMENT_HEADER]: "ultra|0||107374182400|0|1|1" },
        }),
      });
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(CLOUD_ENTITLEMENT_CHANGED_EVENT);
      expect(events[0].detail.fingerprint).toBe("ultra|0||107374182400|0|1|1");
    } finally {
      globalThis.window = previousWindow;
    }
  });

  test("billing return listener triggers immediate + bounded follow-ups on focus and stops once entitlement updates", () => {
    const trialSig = buildSessionEntitlementSignature({
      authenticated: true,
      cloud: { name: "EdgeEver", planCode: "pro", isTrial: true, trialEndsAt: "2027-01-27T00:00:00.000Z" },
      storageQuotaBytes: 536870912,
      readOnly: false,
      allowExternalObjectStorage: false,
      publicSharingEnabled: false,
    });
    const paidSig = buildSessionEntitlementSignature({
      authenticated: true,
      cloud: { name: "EdgeEver", planCode: "pro", isTrial: false, trialEndsAt: null },
      storageQuotaBytes: 10737418240,
      readOnly: false,
      allowExternalObjectStorage: true,
      publicSharingEnabled: true,
    });
    expect(trialSig).not.toBeNull();
    expect(paidSig).not.toBe(trialSig);

    let nowMs = 100_000;
    let visibility = "visible";
    let refreshes = 0;
    const windowListeners = new Map();
    const docListeners = new Map();
    let nextTimerId = 1;
    const timers = new Map();

    syncCloudEntitlementSessionSignature(trialSig);
    markCloudBillingReturnPending(undefined, nowMs);
    expect(getPendingCloudBillingReturn(nowMs)).not.toBeNull();

    const stop = startCloudBillingReturnListener({
      onRefresh: () => {
        refreshes += 1;
      },
      isOffline: () => false,
      getVisibilityState: () => visibility,
      now: () => nowMs,
      followupDelaysMs: [3_000, 8_000],
      coalesceMs: 1_000,
      targetWindow: {
        addEventListener: (type, fn) => windowListeners.set(type, fn),
        removeEventListener: (type) => windowListeners.delete(type),
      },
      targetDocument: {
        addEventListener: (type, fn) => docListeners.set(type, fn),
        removeEventListener: (type) => docListeners.delete(type),
      },
      scheduleTimeout: (fn, ms) => {
        const id = nextTimerId++;
        timers.set(id, { fn, ms });
        return id;
      },
      cancelTimeout: (id) => {
        timers.delete(id);
      },
    });

    // Focusing the window immediately triggers 1 refresh and schedules 2 follow-ups
    nowMs += 2_000;
    windowListeners.get("focus")();
    expect(refreshes).toBe(1);
    expect(timers.size).toBe(2);

    // Firing the first follow-up while still in trial refreshes again
    const [firstTimerId, firstTimer] = [...timers.entries()][0];
    timers.delete(firstTimerId);
    nowMs += firstTimer.ms;
    firstTimer.fn();
    expect(refreshes).toBe(2);

    // Once session updates to paid, pending marker clears and remaining follow-up becomes a no-op
    expect(syncCloudEntitlementSessionSignature(paidSig)).toBe(true);
    expect(getPendingCloudBillingReturn(nowMs)).toBeNull();

    const [secondTimerId, secondTimer] = [...timers.entries()][0];
    timers.delete(secondTimerId);
    nowMs += secondTimer.ms;
    secondTimer.fn();
    expect(refreshes).toBe(2);

    // Subsequent focus does nothing once cleared
    nowMs += 5_000;
    windowListeners.get("focus")();
    expect(refreshes).toBe(2);

    // Pending marker also expires automatically after BILLING_RETURN_WINDOW_MS
    markCloudBillingReturnPending(paidSig, nowMs);
    expect(getPendingCloudBillingReturn(nowMs + BILLING_RETURN_WINDOW_MS + 1)).toBeNull();

    stop();
  });
});
