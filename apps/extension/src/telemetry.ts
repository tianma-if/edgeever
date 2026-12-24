import {
  buildInstallPingPayload,
  classifyDeploymentTarget,
  computeTelemetryFingerprint,
  createAnonymousTelemetryId,
  isUnifiedCloudOrigin,
  isValidTelemetryId,
  normalizeTelemetryArch,
  parseBrowserOsAndVersion,
  probeServerTelemetryFromHealth,
  relaySelfHostedInstanceTelemetry,
  sendTelemetryPing,
  shouldSendDailyTelemetry,
  utcTelemetryDay,
  type BrowserUserAgentDataLike,
  type PersistedTelemetryState,
  type TelemetryDeploymentType,
  type TelemetryOsType,
  type TelemetryServerRuntimeType,
} from "@edgeever/shared/telemetry";

const STORAGE_KEY = "edgeever.telemetry.v1";

interface ChromePlatformInfoLike {
  os?: string;
  arch?: string;
}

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

const mapChromeOs = (os?: string): TelemetryOsType | null => {
  switch ((os ?? "").toLowerCase()) {
    case "mac":
      return "macos";
    case "win":
      return "windows";
    case "linux":
    case "cros":
    case "openbsd":
      return "linux";
    case "android":
      return "android";
    default:
      return null;
  }
};

const readExtensionStorage = async (
  chromeApi: typeof chrome,
): Promise<{ state: PersistedTelemetryState | null; instanceUrl: string; token: string }> => {
  try {
    const result = await chromeApi?.storage?.local?.get?.([STORAGE_KEY, "instanceUrl", "token"]);
    const instanceUrl = typeof result?.instanceUrl === "string" ? result.instanceUrl.trim() : "";
    const token = typeof result?.token === "string" ? result.token.trim() : "";
    const raw = result?.[STORAGE_KEY];
    if (!raw || typeof raw !== "object") return { state: null, instanceUrl, token };
    return {
      instanceUrl,
      token,
      state: {
        installId: isValidTelemetryId(raw.installId) ? raw.installId : "",
        lastSentDay: typeof raw.lastSentDay === "string" ? raw.lastSentDay : "",
        lastFingerprint: typeof raw.lastFingerprint === "string" ? raw.lastFingerprint : "",
        lastDeployment: typeof raw.lastDeployment === "string" ? (raw.lastDeployment as TelemetryDeploymentType) : undefined,
        lastServerRuntime: typeof raw.lastServerRuntime === "string" ? (raw.lastServerRuntime as TelemetryServerRuntimeType) : undefined,
        lastInstanceOrigin: typeof raw.lastInstanceOrigin === "string" ? raw.lastInstanceOrigin : undefined,
        lastInstanceId: isValidTelemetryId(raw.lastInstanceId) ? raw.lastInstanceId : undefined,
        lastServerVersion: typeof raw.lastServerVersion === "string" ? raw.lastServerVersion : undefined,
        lastInstanceSentDay: typeof raw.lastInstanceSentDay === "string" ? raw.lastInstanceSentDay : undefined,
        lastInstanceFingerprint: typeof raw.lastInstanceFingerprint === "string" ? raw.lastInstanceFingerprint : undefined,
      },
    };
  } catch {
    return { state: null, instanceUrl: "", token: "" };
  }
};

const hasOriginPermission = async (chromeApi: typeof chrome, origin: string): Promise<boolean> => {
  const contains = chromeApi?.permissions?.contains;
  if (typeof contains !== "function") return true;
  try {
    const parsed = new URL(origin);
    return Boolean(await contains({ origins: [`${parsed.protocol}//${parsed.hostname}/*`] }));
  } catch {
    return false;
  }
};

const writeExtensionStorage = async (
  chromeApi: typeof chrome,
  state: PersistedTelemetryState,
): Promise<void> => {
  try {
    await chromeApi?.storage?.local?.set?.({ [STORAGE_KEY]: state });
  } catch {
    // Storage errors must never interrupt extension clipping.
  }
};

const readPlatformInfo = async (chromeApi: typeof chrome): Promise<ChromePlatformInfoLike | null> => {
  const fn = chromeApi?.runtime?.getPlatformInfo;
  if (typeof fn !== "function") return null;
  try {
    const maybePromise = fn();
    if (maybePromise && typeof maybePromise.then === "function") {
      return (await maybePromise) as ChromePlatformInfoLike;
    }
    return await new Promise<ChromePlatformInfoLike | null>((resolve) => {
      fn((info: ChromePlatformInfoLike) => resolve(info ?? null));
    });
  } catch {
    return null;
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
      // Fallback to low-entropy value.
    }
  }
  return { platform: uaData.platform };
};

export async function reportExtensionTelemetry(options?: {
  chromeApi?: typeof chrome;
  navigatorObj?: NavigatorWithUaData;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<boolean> {
  const chromeApi = options?.chromeApi ?? (typeof chrome !== "undefined" ? chrome : undefined);
  if (!chromeApi?.runtime) return false;
  if (inFlight && !options?.fetchImpl) return inFlight;

  const run = (async () => {
    const { state: existing, instanceUrl, token } = await readExtensionStorage(chromeApi);
    const installId = existing?.installId || createAnonymousTelemetryId("ext");
    if (!existing?.installId) {
      await writeExtensionStorage(chromeApi, {
        installId,
        lastSentDay: existing?.lastSentDay ?? "",
        lastFingerprint: existing?.lastFingerprint ?? "",
        lastDeployment: existing?.lastDeployment,
        lastServerRuntime: existing?.lastServerRuntime,
      });
    }

    const nav =
      options?.navigatorObj ??
      (typeof navigator !== "undefined" ? (navigator as NavigatorWithUaData) : undefined);
    const [platformInfo, uaData] = await Promise.all([
      readPlatformInfo(chromeApi),
      resolveUaData(nav),
    ]);
    const parsed = parseBrowserOsAndVersion(nav?.userAgent, uaData);
    const os = mapChromeOs(platformInfo?.os) ?? parsed.os;
    const arch =
      normalizeTelemetryArch(platformInfo?.arch) !== "unknown"
        ? normalizeTelemetryArch(platformInfo?.arch)
        : parsed.arch;
    const appVersion = chromeApi.runtime.getManifest?.()?.version ?? "unknown";
    const locale = chromeApi.i18n?.getUILanguage?.() || nav?.language || "unknown";

    const target = instanceUrl
      ? classifyDeploymentTarget(instanceUrl)
      : { deployment: "unknown" as TelemetryDeploymentType, inferredRuntime: "unknown" as TelemetryServerRuntimeType, origin: null };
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
      const shouldProbe =
        target.deployment !== "cloud" ||
        !isUnifiedCloudOrigin(target.origin) ||
        Boolean(token);
      if (shouldProbe && (await hasOriginPermission(chromeApi, target.origin))) {
        const probed = await probeServerTelemetryFromHealth(target.origin, {
          fetchImpl: options?.fetchImpl,
          ...(target.deployment === "cloud" && token ? { authToken: token } : {}),
        });
        if (target.deployment !== "cloud" && probed.runtime !== "unknown") {
          serverRuntime = probed.runtime;
        }
        probedInstanceId = probed.instanceId;
        probedServerVersion = probed.serverVersion;
      }
      if (
        target.deployment !== "cloud" &&
        serverRuntime === "unknown" &&
        existing?.lastDeployment === target.deployment &&
        existing.lastServerRuntime
      ) {
        serverRuntime = existing.lastServerRuntime;
      }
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
      client: "extension",
      os,
      osVersion: platformInfo?.os === "cros" ? "chromeos" : parsed.osVersion,
      arch,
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
      await writeExtensionStorage(chromeApi, currentState);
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
