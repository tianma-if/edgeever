import type { CloudInstanceInfo } from "@edgeever/shared";
import { getConfiguredDesktopApiBaseUrl, getDesktopSessionToken } from "./api";

export type CloudAuthProvider = "google" | "apple" | "github";

export interface CloudLinkedIdentity {
  provider: CloudAuthProvider;
  email: string | null;
  displayName: string | null;
  linkedAt: string;
}

export interface CloudAccountStatus {
  ok: true;
  account: {
    id: string;
    email: string;
    locale?: string;
    marketingConsent?: boolean;
    identities?: CloudLinkedIdentity[];
  };
  tenant: {
    id: string;
    handle: string;
    customDomain?: string | null;
    handleChangedAt?: string | null;
    status: string;
    effectiveStatus: string;
    planCode: string;
    isTrialing: boolean;
  };
}

export interface CloudHandleUpdateResult {
  ok: true;
  handle: string;
  handleChangedAt: string;
}

export class CloudAccountRequestError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "CloudAccountRequestError";
    this.status = status;
    this.code = code;
  }
}

export const isDesktopAppShell = (): boolean =>
  typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable === true;

export const resolveCloudApiOrigin = (cloud?: CloudInstanceInfo | null): string => {
  if (typeof window === "undefined") return "";
  if (isDesktopAppShell()) {
    const desktopBase = getConfiguredDesktopApiBaseUrl().trim();
    if (desktopBase) {
      try {
        return new URL(desktopBase).origin;
      } catch {
        // fall through to billingUrl
      }
    }
  }
  const billingUrl = cloud?.billingUrl?.trim();
  if (billingUrl) {
    try {
      const parsed = new URL(billingUrl, window.location.origin);
      if (parsed.origin === window.location.origin) return "";
      return parsed.origin;
    } catch {
      return "";
    }
  }
  return "";
};

const buildCloudHeaders = (includeJsonContentType = false): Headers => {
  const headers = new Headers();
  if (includeJsonContentType) {
    headers.set("Content-Type", "application/json");
  }
  if (isDesktopAppShell()) {
    const token = getDesktopSessionToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }
  return headers;
};

const buildCloudUrl = (path: string, cloud?: CloudInstanceInfo | null): string => {
  const origin = resolveCloudApiOrigin(cloud);
  return origin ? `${origin}${path}` : path;
};

const parseCloudJsonResponse = async <T>(response: Response): Promise<T> => {
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || data.ok === false) {
    const code = typeof data.error === "string"
      ? data.error
      : typeof (data.error as { code?: unknown } | undefined)?.code === "string"
        ? String((data.error as { code: string }).code)
        : `http_${response.status}`;
    const message = typeof data.message === "string"
      ? data.message
      : typeof (data.error as { message?: unknown } | undefined)?.message === "string"
        ? String((data.error as { message: string }).message)
        : code;
    throw new CloudAccountRequestError(response.status, code, message);
  }
  return data as T;
};

export const fetchCloudAccountStatus = async (
  cloud?: CloudInstanceInfo | null,
): Promise<CloudAccountStatus> => {
  const response = await fetch(buildCloudUrl("/_cloud/billing/status", cloud), {
    method: "GET",
    credentials: "same-origin",
    headers: buildCloudHeaders(false),
  });
  return parseCloudJsonResponse<CloudAccountStatus>(response);
};

export const updateCloudHandle = async (
  handle: string,
  cloud?: CloudInstanceInfo | null,
): Promise<CloudHandleUpdateResult> => {
  const response = await fetch(buildCloudUrl("/_cloud/billing/handle", cloud), {
    method: "PATCH",
    credentials: "same-origin",
    headers: buildCloudHeaders(true),
    body: JSON.stringify({ handle }),
  });
  return parseCloudJsonResponse<CloudHandleUpdateResult>(response);
};

export const unlinkCloudIdentity = async (
  provider: CloudAuthProvider,
  cloud?: CloudInstanceInfo | null,
): Promise<{ ok: true }> => {
  const response = await fetch(
    buildCloudUrl(`/_cloud/billing/identities/${encodeURIComponent(provider)}`, cloud),
    {
      method: "DELETE",
      credentials: "same-origin",
      headers: buildCloudHeaders(false),
    },
  );
  return parseCloudJsonResponse<{ ok: true }>(response);
};

export const revokeAllCloudSessions = async (
  cloud?: CloudInstanceInfo | null,
): Promise<{ ok: true }> => {
  const response = await fetch(buildCloudUrl("/_cloud/billing/sessions/revoke-all", cloud), {
    method: "POST",
    credentials: "same-origin",
    headers: buildCloudHeaders(false),
  });
  return parseCloudJsonResponse<{ ok: true }>(response);
};

export const updateCloudAccountPreferences = async (
  preferences: { marketingConsent: boolean },
  cloud?: CloudInstanceInfo | null,
): Promise<{ ok: true }> => {
  const response = await fetch(buildCloudUrl("/_cloud/billing/preferences", cloud), {
    method: "PATCH",
    credentials: "same-origin",
    headers: buildCloudHeaders(true),
    body: JSON.stringify(preferences),
  });
  return parseCloudJsonResponse<{ ok: true }>(response);
};

export const deleteCloudAccount = async (
  confirmEmail: string,
  cloud?: CloudInstanceInfo | null,
): Promise<{ ok: true }> => {
  const response = await fetch(buildCloudUrl("/_cloud/billing/account", cloud), {
    method: "DELETE",
    credentials: "same-origin",
    headers: buildCloudHeaders(true),
    body: JSON.stringify({ confirmEmail }),
  });
  return parseCloudJsonResponse<{ ok: true }>(response);
};

const extractFilenameFromDisposition = (header: string | null): string => {
  if (!header) return "edgeever-account.json";
  const match = header.match(/filename="?([^";\r\n]+)"?/i);
  return match?.[1]?.trim() || "edgeever-account.json";
};

export const exportCloudAccountMetadata = async (
  cloud?: CloudInstanceInfo | null,
): Promise<void> => {
  const response = await fetch(buildCloudUrl("/_cloud/billing/account/export", cloud), {
    method: "GET",
    credentials: "same-origin",
    headers: buildCloudHeaders(false),
  });
  if (!response.ok) {
    await parseCloudJsonResponse(response);
    return;
  }
  const blob = await response.blob();
  const filename = extractFilenameFromDisposition(response.headers.get("Content-Disposition"));
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

export const buildCloudIdentityLinkAction = (
  provider: CloudAuthProvider,
  cloud?: CloudInstanceInfo | null,
): { href: string; openInNewTab: boolean } => {
  const returnTo = encodeURIComponent("/settings?tab=account");
  if (!isDesktopAppShell() && resolveCloudApiOrigin(cloud) === "") {
    return {
      href: `/_cloud/auth/${provider}/start?mode=link&return_to=${returnTo}`,
      openInNewTab: false,
    };
  }
  const origin = resolveCloudApiOrigin(cloud);
  return {
    href: origin ? `${origin}/settings?tab=account` : "/settings?tab=account",
    openInNewTab: true,
  };
};
