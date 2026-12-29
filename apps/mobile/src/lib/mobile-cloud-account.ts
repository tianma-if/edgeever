import type { CloudInstanceInfo } from "@edgeever/shared/mobile-native";
import { MOBILE_CLOUD_ORIGIN } from "./mobile-cloud-oauth";

export type MobileCloudAuthProvider = "google" | "apple" | "github";

export interface MobileCloudLinkedIdentity {
  provider: MobileCloudAuthProvider;
  email: string | null;
  displayName: string | null;
  linkedAt: string;
}

export interface MobileCloudTenantStatus {
  id?: string;
  handle?: string;
  status?: string;
  effectiveStatus?: string;
  planCode?: string;
  storageQuotaBytes?: number;
  storageUsedBytes?: number;
  readOnly?: boolean;
  trialEndsAt?: string | null;
  trialDaysRemaining?: number | null;
  isTrialing?: boolean;
  gracePeriodEndsAt?: string | null;
  readonlyEndsAt?: string | null;
}

export interface MobileCloudSubscriptionStatus {
  id?: string;
  provider?: string;
  status?: string;
  billingCycle?: string;
  currentPeriodEnd?: string | null;
  daysRemaining?: number | null;
}

export interface MobileCloudAccountStatus {
  ok: true;
  account: {
    id: string;
    email: string;
    locale?: string;
    marketingConsent?: boolean;
    identities?: MobileCloudLinkedIdentity[];
  };
  tenant?: MobileCloudTenantStatus;
  subscription?: MobileCloudSubscriptionStatus | null;
}

export type MobileCloudPlanKind =
  | "suspended"
  | "readonly"
  | "grace"
  | "trial"
  | "free"
  | "ultra"
  | "pro"
  | "cloud";

export interface MobileCloudPlanSummary {
  kind: MobileCloudPlanKind;
  dateLabel: string | null;
  daysRemaining: number | null;
  storageUsedBytes: number | null;
  storageQuotaBytes: number | null;
  readOnly: boolean;
  isAlert: boolean;
}

const formatIsoDatePrefix = (iso: string | null | undefined): string | null => {
  const trimmed = iso?.trim();
  if (!trimmed || trimmed.length < 10) return null;
  return trimmed.slice(0, 10);
};

const computeDaysRemainingFromIso = (
  iso: string | null | undefined,
  nowMs: number = Date.now(),
): number | null => {
  const trimmed = iso?.trim();
  if (!trimmed) return null;
  const endMs = Date.parse(trimmed);
  if (!Number.isFinite(endMs)) return null;
  return Math.max(0, Math.ceil((endMs - nowMs) / (24 * 60 * 60 * 1000)));
};

export const resolveMobileCloudPlanSummary = (
  status: MobileCloudAccountStatus | null | undefined,
  session: {
    cloud?: CloudInstanceInfo | null;
    storageQuotaBytes?: number | null;
    storageUsedBytes?: number | null;
    readOnly?: boolean;
  } | null | undefined,
  nowMs: number = Date.now(),
): MobileCloudPlanSummary => {
  const tenant = status?.tenant;
  const sub = status?.subscription;
  const effective = (tenant?.effectiveStatus ?? tenant?.status)?.trim().toLowerCase() ?? "";
  const readOnly = Boolean(tenant?.readOnly || session?.readOnly || effective === "readonly_export");
  const storageQuotaBytes = tenant?.storageQuotaBytes ?? session?.storageQuotaBytes ?? null;
  const storageUsedBytes = tenant?.storageUsedBytes ?? session?.storageUsedBytes ?? null;

  if (effective === "suspended") {
    return {
      kind: "suspended",
      dateLabel: null,
      daysRemaining: null,
      storageUsedBytes,
      storageQuotaBytes,
      readOnly: true,
      isAlert: true,
    };
  }

  if (readOnly) {
    return {
      kind: "readonly",
      dateLabel: formatIsoDatePrefix(tenant?.readonlyEndsAt),
      daysRemaining: null,
      storageUsedBytes,
      storageQuotaBytes,
      readOnly: true,
      isAlert: true,
    };
  }

  if (effective === "grace_period") {
    return {
      kind: "grace",
      dateLabel: formatIsoDatePrefix(tenant?.gracePeriodEndsAt),
      daysRemaining: computeDaysRemainingFromIso(tenant?.gracePeriodEndsAt, nowMs),
      storageUsedBytes,
      storageQuotaBytes,
      readOnly: false,
      isAlert: true,
    };
  }

  const isTrialing = tenant?.isTrialing ?? session?.cloud?.isTrial ?? false;
  if (isTrialing) {
    const trialEndsAt = tenant?.trialEndsAt ?? session?.cloud?.trialEndsAt;
    const daysRemaining =
      typeof tenant?.trialDaysRemaining === "number"
        ? tenant.trialDaysRemaining
        : computeDaysRemainingFromIso(trialEndsAt, nowMs);
    return {
      kind: "trial",
      dateLabel: formatIsoDatePrefix(trialEndsAt),
      daysRemaining,
      storageUsedBytes,
      storageQuotaBytes,
      readOnly: false,
      isAlert: daysRemaining !== null && daysRemaining <= 7,
    };
  }

  const planCode = (tenant?.planCode ?? session?.cloud?.planCode)?.trim().toLowerCase();
  const kind: MobileCloudPlanKind =
    planCode === "ultra"
      ? "ultra"
      : planCode === "pro"
        ? "pro"
        : planCode === "free"
          ? "free"
          : "cloud";
  const periodEnd = sub?.currentPeriodEnd ?? null;
  const daysRemaining =
    typeof sub?.daysRemaining === "number"
      ? sub.daysRemaining
      : computeDaysRemainingFromIso(periodEnd, nowMs);

  return {
    kind,
    dateLabel: formatIsoDatePrefix(periodEnd),
    daysRemaining,
    storageUsedBytes,
    storageQuotaBytes,
    readOnly: false,
    isAlert: false,
  };
};

export class MobileCloudAccountError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "MobileCloudAccountError";
    this.status = status;
    this.code = code;
  }
}

const MANAGED_CLOUD_HOST = (() => {
  try {
    return new URL(MOBILE_CLOUD_ORIGIN).hostname.toLowerCase();
  } catch {
    return "app.edgeever.app";
  }
})();

export const isManagedCloudOrigin = (baseUrl: string | null | undefined): boolean => {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return false;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    return host === MANAGED_CLOUD_HOST || host.endsWith(".edgeever.app");
  } catch {
    return false;
  }
};

export const isCloudMobileSession = (
  session: { baseUrl?: string | null; cloud?: CloudInstanceInfo | null } | null | undefined,
): boolean => {
  if (!session) return false;
  if (session.cloud) return true;
  return isManagedCloudOrigin(session.baseUrl);
};

export const resolveSafeMobileAvatarUrl = (avatarUrl: string | null | undefined): string | null => {
  const trimmed = avatarUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
};

export const resolveMobileAvatarInitials = (
  user: { displayName?: string | null; username?: string | null } | null | undefined,
  fallbackEmail?: string | null,
): string => {
  const source = (user?.displayName?.trim() || fallbackEmail?.trim() || user?.username?.trim() || "").trim();
  if (!source) return "";
  const primary = source.includes("@") ? (source.split("@")[0] || source) : source;
  const parts = primary.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0]!)[0] ?? "";
    const second = Array.from(parts[1]!)[0] ?? "";
    return `${first}${second}`.toUpperCase();
  }
  const chars = Array.from(primary);
  if (chars.length === 0) return "";
  const firstChar = chars[0]!;
  // Keep a single character for CJK/non-Latin scripts; up to 2 letters for Latin handles.
  if (firstChar.charCodeAt(0) > 0x2e7f) {
    return firstChar;
  }
  return chars.slice(0, 2).join("").toUpperCase();
};

const normalizeCloudOrigin = (baseUrl: string): string => {
  const parsed = new URL(baseUrl.trim());
  return parsed.origin;
};

const parseCloudJsonResponse = async <T>(response: Response): Promise<T> => {
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || data.ok === false) {
    const errorField = data.error;
    const code = typeof errorField === "string"
      ? errorField
      : typeof (errorField as { code?: unknown } | undefined)?.code === "string"
        ? String((errorField as { code: string }).code)
        : `http_${response.status}`;
    const message = typeof data.message === "string"
      ? data.message
      : typeof (errorField as { message?: unknown } | undefined)?.message === "string"
        ? String((errorField as { message: string }).message)
        : code;
    throw new MobileCloudAccountError(response.status, code, message);
  }
  return data as T;
};

type MobileCloudRequestContext = {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
};

export const fetchMobileCloudAccountStatus = async ({
  baseUrl,
  token,
  fetchImpl = fetch,
}: MobileCloudRequestContext): Promise<MobileCloudAccountStatus> => {
  const origin = normalizeCloudOrigin(baseUrl);
  const response = await fetchImpl(`${origin}/_cloud/billing/status`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  return parseCloudJsonResponse<MobileCloudAccountStatus>(response);
};

export const unlinkMobileCloudIdentity = async ({
  baseUrl,
  token,
  provider,
  fetchImpl = fetch,
}: MobileCloudRequestContext & { provider: MobileCloudAuthProvider }): Promise<{ ok: true }> => {
  const origin = normalizeCloudOrigin(baseUrl);
  const response = await fetchImpl(
    `${origin}/_cloud/billing/identities/${encodeURIComponent(provider)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    },
  );
  return parseCloudJsonResponse<{ ok: true }>(response);
};

export const revokeAllMobileCloudSessions = async ({
  baseUrl,
  token,
  fetchImpl = fetch,
}: MobileCloudRequestContext): Promise<{ ok: true }> => {
  const origin = normalizeCloudOrigin(baseUrl);
  const response = await fetchImpl(`${origin}/_cloud/billing/sessions/revoke-all`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  return parseCloudJsonResponse<{ ok: true }>(response);
};

export const deleteMobileCloudAccount = async ({
  baseUrl,
  token,
  confirmEmail,
  fetchImpl = fetch,
}: MobileCloudRequestContext & { confirmEmail: string }): Promise<{ ok: true }> => {
  const origin = normalizeCloudOrigin(baseUrl);
  const response = await fetchImpl(`${origin}/_cloud/billing/account`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ confirmEmail }),
  });
  return parseCloudJsonResponse<{ ok: true }>(response);
};
