import { getDesktopSessionToken } from "./api";
import { markCloudBillingReturnPending } from "./cloud-entitlement-sync";

export const requestDesktopBillingHandoffUrl = async (
  billingHref: string,
  options?: {
    token?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<string> => {
  const token = (options?.token ?? getDesktopSessionToken())?.trim();
  if (!token) return billingHref;

  let parsed: URL;
  try {
    parsed = new URL(billingHref);
  } catch {
    return billingHref;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return billingHref;
  }

  const targetPath = `${parsed.pathname}${parsed.search}`.startsWith("/_cloud/billing")
    ? `${parsed.pathname}${parsed.search}`
    : "/_cloud/billing";

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchImpl(`${parsed.origin}/_cloud/billing/handoff`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ targetPath }),
      signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(5_000)
        : undefined,
    });
    if (!res.ok) return billingHref;
    const data = (await res.json().catch(() => null)) as { ok?: boolean; url?: string } | null;
    if (!data?.ok || typeof data.url !== "string") return billingHref;
    const resolved = new URL(data.url);
    if (resolved.origin !== parsed.origin || resolved.pathname !== "/_cloud/billing/handoff") {
      return billingHref;
    }
    return resolved.toString();
  } catch {
    return billingHref;
  }
};

let handoffInFlight = false;

export const handleCloudBillingLinkClick = (
  event: { preventDefault?: () => void } | null,
  billingLink: { href: string; openInNewTab: boolean },
) => {
  markCloudBillingReturnPending();
  if (typeof window === "undefined" || window.edgeeverDesktop?.isAvailable !== true) {
    return;
  }
  const token = getDesktopSessionToken();
  if (!token) return;

  event?.preventDefault?.();
  if (handoffInFlight) return;
  handoffInFlight = true;
  void requestDesktopBillingHandoffUrl(billingLink.href, { token })
    .then((targetUrl) => {
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    })
    .finally(() => {
      handoffInFlight = false;
    });
};
