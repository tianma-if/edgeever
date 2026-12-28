import { describe, expect, test } from "bun:test";
import {
  CLOUD_ENTITLEMENT_HEADER,
  createMobileCloudEntitlementTracker,
  extractRequestPathname,
} from "./mobile-cloud-entitlement";

describe("mobile-cloud-entitlement", () => {
  test("extracts pathnames from string, URL, and Request inputs", () => {
    expect(extractRequestPathname("https://app.edgeever.app/api/v1/sync/changes?since=10")).toBe("/api/v1/sync/changes");
    expect(extractRequestPathname(new URL("https://app.edgeever.app/api/v1/auth/session"))).toBe("/api/v1/auth/session");
    expect(extractRequestPathname(new Request("https://app.edgeever.app/api/v1/memos"))).toBe("/api/v1/memos");
    expect(CLOUD_ENTITLEMENT_HEADER).toBe("X-EdgeEver-Cloud-Entitlement");
  });

  test("triggers refresh when a cold-started session with persisted fingerprint sees an upgraded plan on another device", () => {
    const tracker = createMobileCloudEntitlementTracker();
    const scope = "https://app.edgeever.app\0tok_1";

    tracker.syncScope({
      scope,
      persistedFingerprint: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
    });

    // Unchanged response does not trigger refresh
    expect(
      tracker.observe({
        scope,
        pathname: "/api/v1/sync/changes",
        headerValue: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
        isCloudSession: true,
      }),
    ).toEqual({
      shouldRefresh: false,
      fingerprint: "pro|1|2027-01-27T00:00:00.000Z|536870912|0|0|0",
    });

    // Desktop completed payment while app was closed -> first sync sees new header and triggers refresh
    expect(
      tracker.observe({
        scope,
        pathname: "/api/v1/sync/changes",
        headerValue: "pro|0||10737418240|0|1|1",
        isCloudSession: true,
      }),
    ).toEqual({
      shouldRefresh: true,
      fingerprint: "pro|0||10737418240|0|1|1",
    });

    // Subsequent calls with upgraded header do not re-trigger
    expect(
      tracker.observe({
        scope,
        pathname: "/api/v1/memos",
        headerValue: "pro|0||10737418240|0|1|1",
        isCloudSession: true,
      }),
    ).toEqual({
      shouldRefresh: false,
      fingerprint: "pro|0||10737418240|0|1|1",
    });
  });

  test("backfills once for legacy cloud sessions lacking a persisted fingerprint and stays silent on /api/v1/auth/session", () => {
    const tracker = createMobileCloudEntitlementTracker();
    const scope = "https://app.edgeever.app\0legacy_tok";

    tracker.syncScope({ scope, persistedFingerprint: null });

    expect(
      tracker.observe({
        scope,
        pathname: "/api/v1/sync/changes",
        headerValue: "ultra|0||107374182400|0|1|1",
        isCloudSession: true,
      }),
    ).toEqual({
      shouldRefresh: true,
      fingerprint: "ultra|0||107374182400|0|1|1",
    });

    // The triggered /api/v1/auth/session response updates fingerprint without re-triggering
    expect(
      tracker.observe({
        scope,
        pathname: "/api/v1/auth/session",
        headerValue: "ultra|0||107374182400|0|1|1",
        isCloudSession: true,
      }),
    ).toEqual({
      shouldRefresh: false,
      fingerprint: "ultra|0||107374182400|0|1|1",
    });

    // Self-hosted responses without the header are ignored
    expect(
      tracker.observe({
        scope,
        pathname: "/api/v1/sync/changes",
        headerValue: null,
        isCloudSession: false,
      }),
    ).toEqual({
      shouldRefresh: false,
      fingerprint: null,
    });
  });
});
