import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";
import {
  buildInstallPingPayload,
  classifyDeploymentTarget,
  computeTelemetryFingerprint,
  createAnonymousTelemetryId,
  isUnifiedCloudOrigin,
  isValidTelemetryId,
  normalizeTelemetryOsVersion,
  probeServerTelemetryFromHealth,
  relaySelfHostedInstanceTelemetry,
  sendTelemetryPing,
  shouldSendDailyTelemetry,
  utcTelemetryDay,
  type PersistedTelemetryState,
  type TelemetryDeploymentType,
  type TelemetryServerRuntimeType,
} from "@edgeever/shared/telemetry";
import { readMobileLastInstanceUrl } from "./preferences";

const STORAGE_KEY = "edgeever.telemetry.v1";
const MOBILE_SESSION_KEY = "edgeever.mobile.session";

const ANDROID_API_TO_RELEASE: Record<number, string> = {
  36: "16",
  35: "15",
  34: "14",
  33: "13",
  32: "12",
  31: "12",
  30: "11",
  29: "10",
  28: "9",
  27: "8.1",
  26: "8.0",
};

interface AsyncStorageLike {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

let inFlight: Promise<boolean> | null = null;

export function resolveMobileOsVersion(
  os: string,
  version: string | number,
  constants?: { Release?: string; Version?: number } | null,
): string {
  if (os === "android") {
    const release = typeof constants?.Release === "string" ? constants.Release.trim() : "";
    if (release) return normalizeTelemetryOsVersion(release);
    const apiLevel = typeof version === "number" ? version : Number(version);
    if (Number.isFinite(apiLevel) && ANDROID_API_TO_RELEASE[apiLevel]) {
      return ANDROID_API_TO_RELEASE[apiLevel];
    }
    return normalizeTelemetryOsVersion(String(version));
  }
  return normalizeTelemetryOsVersion(String(version));
}

const readState = async (storage: AsyncStorageLike): Promise<PersistedTelemetryState | null> => {
  try {
    const raw = await storage.getItem(STORAGE_KEY);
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

const writeState = async (storage: AsyncStorageLike, state: PersistedTelemetryState) => {
  try {
    await storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Persistence errors must never interrupt app startup.
  }
};

const readStoredMobileSessionHints = async (): Promise<{ baseUrl: string; token: string }> => {
  try {
    const raw = await SecureStore.getItemAsync(MOBILE_SESSION_KEY);
    if (!raw) return { baseUrl: "", token: "" };
    const parsed = JSON.parse(raw) as { baseUrl?: unknown; token?: unknown };
    return {
      baseUrl: typeof parsed?.baseUrl === "string" ? parsed.baseUrl.trim() : "",
      token: typeof parsed?.token === "string" ? parsed.token.trim() : "",
    };
  } catch {
    return { baseUrl: "", token: "" };
  }
};

export async function reportMobileTelemetry(options?: {
  storage?: AsyncStorageLike;
  baseUrl?: string;
  authToken?: string;
  platformOs?: string;
  platformVersion?: string | number;
  platformConstants?: { Release?: string; Version?: number } | null;
  appVersion?: string;
  locale?: string;
  fetchImpl?: typeof fetch;
  now?: Date;
  allowDev?: boolean;
}): Promise<boolean> {
  if (!options?.allowDev && typeof __DEV__ !== "undefined" && __DEV__) {
    return false;
  }

  const storage = options?.storage ?? AsyncStorage;
  if (inFlight && !options?.fetchImpl) return inFlight;

  const run = (async () => {
    const existing = await readState(storage);
    const osRaw = options?.platformOs ?? Platform.OS;
    const client = osRaw === "ios" ? "ios" : "android";
    const os = osRaw === "ios" ? "ios" : "android";
    const installId = existing?.installId || createAnonymousTelemetryId(client);
    if (!existing?.installId) {
      await writeState(storage, {
        installId,
        lastSentDay: existing?.lastSentDay ?? "",
        lastFingerprint: existing?.lastFingerprint ?? "",
      });
    }

    const platformConstants =
      options?.platformConstants !== undefined
        ? options.platformConstants
        : (Platform.constants as { Release?: string; Version?: number } | undefined);
    const osVersion = resolveMobileOsVersion(
      osRaw,
      options?.platformVersion ?? Platform.Version,
      platformConstants,
    );
    const appVersion =
      options?.appVersion ??
      Constants.expoConfig?.version ??
      "unknown";
    const locale =
      options?.locale ??
      Intl.DateTimeFormat().resolvedOptions().locale ??
      "unknown";

    const storedSession =
      options?.baseUrl !== undefined && options?.authToken !== undefined
        ? { baseUrl: options.baseUrl, token: options.authToken }
        : await readStoredMobileSessionHints();
    const resolvedBaseUrl =
      options?.baseUrl ?? (storedSession.baseUrl || (await readMobileLastInstanceUrl()));
    const resolvedAuthToken = options?.authToken ?? storedSession.token;
    const target = resolvedBaseUrl
      ? classifyDeploymentTarget(resolvedBaseUrl)
      : {
          deployment: existing?.lastDeployment ?? ("unknown" as TelemetryDeploymentType),
          inferredRuntime: existing?.lastServerRuntime ?? ("unknown" as TelemetryServerRuntimeType),
          origin: null,
        };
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
        Boolean(resolvedAuthToken);
      if (shouldProbe) {
        const probed = await probeServerTelemetryFromHealth(target.origin, {
          fetchImpl: options?.fetchImpl,
          ...(target.deployment === "cloud" && resolvedAuthToken
            ? { authToken: resolvedAuthToken }
            : {}),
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
      client,
      os,
      osVersion,
      arch: "arm64",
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
      await writeState(storage, currentState);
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

export function subscribeMobileTelemetry(): () => void {
  void reportMobileTelemetry();
  const subscription = AppState.addEventListener("change", (nextState) => {
    if (nextState === "active") {
      void reportMobileTelemetry();
    }
  });
  return () => subscription.remove();
}
