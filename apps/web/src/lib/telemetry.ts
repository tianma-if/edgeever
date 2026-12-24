import {
  buildInstallPingPayload,
  classifyDeploymentTarget,
  computeTelemetryFingerprint,
  createAnonymousTelemetryId,
  isValidTelemetryId,
  parseBrowserOsAndVersion,
  probeServerTelemetryFromHealth,
  relaySelfHostedInstanceTelemetry,
  sendTelemetryPing,
  shouldSendDailyTelemetry,
  utcTelemetryDay,
  type BrowserUserAgentDataLike,
  type PersistedTelemetryState,
  type TelemetryDeploymentType,
  type TelemetryServerRuntimeType,
} from "@edgeever/shared/telemetry";

const STORAGE_KEY = "edgeever.telemetry.v1";

interface NavigatorWithUaData extends Navigator {
  userAgentData?: {
    platform?: string;
    getHighEntropyValues?: (
      hints: string[],
    ) => Promise<{
      platform?: string;
      platformVersion?: string;
      architecture?: string;
      bitness?: string;
    }>;
  };
}

let inFlight: Promise<boolean> | null = null;
let listenersInstalled = false;

const readState = (storage: Pick<Storage, "getItem">): PersistedTelemetryState | null => {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedTelemetryState>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      installId: isValidTelemetryId(parsed.installId) ? parsed.installId : "",
      lastSentDay: typeof parsed.lastSentDay === "string" ? parsed.lastSentDay : "",
      lastFingerprint: typeof parsed.lastFingerprint === "string" ? parsed.lastFingerprint : "",
      lastDeployment: typeof parsed.lastDeployment === "string" ? (parsed.lastDeployment as TelemetryDeploymentType) : undefined,
      lastServerRuntime: typeof parsed.lastServerRuntime === "string" ? (parsed.lastServerRuntime as TelemetryServerRuntimeType) : undefined,
      lastInstanceOrigin: typeof parsed.lastInstanceOrigin === "string" ? parsed.lastInstanceOrigin : undefined,
      lastInstanceId: isValidTelemetryId(parsed.lastInstanceId) ? parsed.lastInstanceId : undefined,
      lastServerVersion: typeof parsed.lastServerVersion === "string" ? parsed.lastServerVersion : undefined,
      lastInstanceSentDay: typeof parsed.lastInstanceSentDay === "string" ? parsed.lastInstanceSentDay : undefined,
      lastInstanceFingerprint: typeof parsed.lastInstanceFingerprint === "string" ? parsed.lastInstanceFingerprint : undefined,
    };
  } catch {
    return null;
  }
};

const writeState = (storage: Pick<Storage, "setItem">, state: PersistedTelemetryState) => {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private browsing or quota errors must never affect the workspace.
  }
};

const resolveUaData = async (nav: NavigatorWithUaData | undefined): Promise<BrowserUserAgentDataLike | null> => {
  const uaData = nav?.userAgentData;
  if (!uaData) return null;
  if (typeof uaData.getHighEntropyValues === "function") {
    try {
      const high = await uaData.getHighEntropyValues([
        "platform",
        "platformVersion",
        "architecture",
        "bitness",
      ]);
      return {
        platform: high.platform ?? uaData.platform,
        platformVersion: high.platformVersion,
        architecture: high.architecture,
        bitness: high.bitness,
      };
    } catch {
      // Fall back to low-entropy platform value.
    }
  }
  return { platform: uaData.platform };
};

export async function reportWebTelemetry(options?: {
  appVersion?: string;
  locale?: string;
  originUrl?: string;
  storage?: Pick<Storage, "getItem" | "setItem">;
  navigatorObj?: NavigatorWithUaData;
  fetchImpl?: typeof fetch;
  now?: Date;
  skipDesktopCheck?: boolean;
}): Promise<boolean> {
  if (!options?.skipDesktopCheck) {
    if (typeof window === "undefined") return false;
    const desktopBuild = typeof __EDGEEVER_DESKTOP_BUILD__ !== "undefined" && __EDGEEVER_DESKTOP_BUILD__;
    if (desktopBuild || window.edgeeverDesktop?.isAvailable === true) return false;
  }

  const nav = options?.navigatorObj ?? (typeof navigator !== "undefined" ? (navigator as NavigatorWithUaData) : undefined);
  if (nav?.webdriver === true) return false;

  const storage = options?.storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!storage) return false;

  if (inFlight && !options?.fetchImpl) return inFlight;

  const run = (async () => {
    const existing = readState(storage);
    const installId = existing?.installId || createAnonymousTelemetryId("web");
    if (!existing?.installId) {
      writeState(storage, {
        installId,
        lastSentDay: existing?.lastSentDay ?? "",
        lastFingerprint: existing?.lastFingerprint ?? "",
      });
    }

    const uaData = await resolveUaData(nav);
    const parsed = parseBrowserOsAndVersion(nav?.userAgent, uaData);
    const docLang = typeof document !== "undefined" ? document.documentElement.lang : "";
    const locale = options?.locale || docLang || nav?.language || "unknown";
    const appVersion =
      options?.appVersion ??
      (typeof __EDGEEVER_APP_VERSION__ !== "undefined" ? __EDGEEVER_APP_VERSION__ : "unknown");

    const originUrl =
      options?.originUrl ??
      (typeof window !== "undefined" ? window.location.origin : "");
    const target = classifyDeploymentTarget(originUrl);
    const sameOriginCache = Boolean(
      target.origin &&
        existing?.lastInstanceOrigin &&
        existing.lastInstanceOrigin === target.origin,
    );
    let serverRuntime: TelemetryServerRuntimeType = target.inferredRuntime;
    let probedInstanceId: string | null = null;
    let probedServerVersion = "unknown";
    if (
      target.origin &&
      (target.deployment === "cloud" ||
        target.deployment === "self_hosted" ||
        target.deployment === "self_hosted_lan")
    ) {
      const probed = await probeServerTelemetryFromHealth(target.origin, {
        fetchImpl: options?.fetchImpl,
        ...(target.deployment === "cloud" ? { credentials: "include" as const } : {}),
      });
      if (target.deployment !== "cloud") {
        if (probed.runtime !== "unknown") {
          serverRuntime = probed.runtime;
        } else if (
          serverRuntime === "unknown" &&
          existing?.lastDeployment === target.deployment &&
          existing.lastServerRuntime
        ) {
          serverRuntime = existing.lastServerRuntime;
        }
      }
      probedInstanceId = probed.instanceId;
      probedServerVersion = probed.serverVersion;
    }

    const resolvedInstanceId =
      target.deployment === "local"
        ? null
        : probedInstanceId ??
          (sameOriginCache || (!existing?.lastInstanceOrigin && existing?.lastDeployment === target.deployment)
            ? (existing?.lastInstanceId ?? null)
            : null);

    const payload = buildInstallPingPayload({
      installId,
      client: "web",
      os: parsed.os,
      osVersion: parsed.osVersion,
      arch: parsed.arch,
      appVersion,
      locale,
      deployment: target.deployment,
      serverRuntime,
      instanceId: resolvedInstanceId,
    });

    const today = utcTelemetryDay(options?.now);
    const fingerprint = computeTelemetryFingerprint(payload);
    let currentState: PersistedTelemetryState = {
      ...(existing ?? { installId, lastSentDay: "", lastFingerprint: "" }),
      installId,
      lastDeployment: payload.deployment,
      ...(serverRuntime !== "unknown" ? { lastServerRuntime: serverRuntime } : {}),
      ...(target.origin ? { lastInstanceOrigin: target.origin } : {}),
      ...(resolvedInstanceId ? { lastInstanceId: resolvedInstanceId } : {}),
    };

    let installSent = false;
    if (shouldSendDailyTelemetry(existing, fingerprint, today)) {
      installSent = await sendTelemetryPing(payload, { fetchImpl: options?.fetchImpl });
      if (installSent) {
        currentState = {
          ...currentState,
          lastSentDay: today,
          lastFingerprint: fingerprint,
        };
      }
    }

    const relay = await relaySelfHostedInstanceTelemetry({
      state: currentState,
      deployment: target.deployment,
      instanceId: resolvedInstanceId,
      serverRuntime,
      serverVersion: probedServerVersion,
      todayUtc: today,
      fetchImpl: options?.fetchImpl,
    });
    currentState = relay.nextState;

    if (installSent || relay.sent || serverRuntime !== "unknown" || probedInstanceId) {
      writeState(storage, currentState);
    }
    return installSent || relay.sent;
  })();

  if (!options?.fetchImpl) {
    inFlight = run.finally(() => {
      inFlight = null;
    });
    return inFlight;
  }
  return run;
}

export function startWebTelemetry(): void {
  if (typeof window === "undefined") return;
  if (listenersInstalled) return;
  listenersInstalled = true;

  window.setTimeout(() => {
    void reportWebTelemetry();
  }, 2_000);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void reportWebTelemetry();
    }
  });
}
