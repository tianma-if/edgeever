import type { CloudInstanceInfo } from "@edgeever/shared/mobile-native";
import { MOBILE_CLOUD_ORIGIN } from "./mobile-cloud-oauth";

export type MobileCloudAuthProvider = "google" | "apple" | "github";

export interface MobileCloudLinkedIdentity {
  provider: MobileCloudAuthProvider;
  email: string | null;
  displayName: string | null;
  linkedAt: string;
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
}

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
