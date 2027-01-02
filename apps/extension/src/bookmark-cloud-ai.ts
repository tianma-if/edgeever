import { BOOKMARK_CATEGORY_KEYS, type BookmarkCategoryKey } from "./bookmark";
import { normalizeInstanceUrl, type ExtensionSettings } from "./extension";

export const CLOUD_AI_BATCH_LIMIT = 40;

export type CloudAiCreditsStatus =
  | {
      supported: true;
      gatewayConfigured: boolean;
      planCode: string;
      balance: number;
      includedBalance: number;
      purchasedBalance: number;
      topupAvailable: boolean;
      topupPackCredits: number;
      upgradeUrl: string;
    }
  | {
      supported: false;
      reason: "self_hosted_or_unavailable" | "unauthorized" | "network_error";
    };

export interface CloudBookmarkAiInput {
  id: string;
  title: string;
  url: string;
  folder?: string;
}

export interface CloudBookmarkAiItemResult {
  id: string;
  categoryKey: BookmarkCategoryKey;
  summary: string;
}

export interface CloudBookmarkAiBatchOutcome {
  results: CloudBookmarkAiItemResult[];
  creditsCharged: number;
  remainingBalance: number | null;
  exhausted: boolean;
  upgradeUrl: string | null;
  unsupported: boolean;
}

const VALID_CATEGORY_KEYS = new Set<string>(BOOKMARK_CATEGORY_KEYS);

export async function fetchCloudAiCreditsStatus(
  settings: Pick<ExtensionSettings, "instanceUrl" | "token">,
  fetchImpl: typeof fetch = fetch,
): Promise<CloudAiCreditsStatus> {
  const baseUrl = normalizeInstanceUrl(settings.instanceUrl);
  if (!baseUrl || !settings.token.trim()) {
    return { supported: false, reason: "unauthorized" };
  }
  try {
    const res = await fetchImpl(`${baseUrl}/api/v1/cloud/ai/credits`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${settings.token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) {
      return { supported: false, reason: "self_hosted_or_unavailable" };
    }
    if (res.status === 401 || res.status === 403) {
      return { supported: false, reason: "unauthorized" };
    }
    if (!res.ok) {
      return { supported: false, reason: "network_error" };
    }
    const data = (await res.json().catch(() => null)) as {
      available?: boolean;
      gatewayConfigured?: boolean;
      planCode?: string;
      balance?: number;
      includedBalance?: number;
      purchasedBalance?: number;
      topupAvailable?: boolean;
      topupPackCredits?: number;
      upgradeUrl?: string;
    } | null;
    if (!data || !data.available) {
      return { supported: false, reason: "self_hosted_or_unavailable" };
    }
    return {
      supported: true,
      gatewayConfigured: data.gatewayConfigured !== false,
      planCode: typeof data.planCode === "string" ? data.planCode : "free",
      balance: Math.max(0, Number(data.balance ?? 0)),
      includedBalance: Math.max(0, Number(data.includedBalance ?? 0)),
      purchasedBalance: Math.max(0, Number(data.purchasedBalance ?? 0)),
      topupAvailable: Boolean(data.topupAvailable),
      topupPackCredits: Math.max(0, Number(data.topupPackCredits ?? 0)),
      upgradeUrl: typeof data.upgradeUrl === "string" && data.upgradeUrl
        ? data.upgradeUrl
        : `${baseUrl}/_cloud/billing?buy=ai_credits`,
    };
  } catch {
    return { supported: false, reason: "network_error" };
  }
}

export async function classifyBookmarksWithCloudAi(
  settings: Pick<ExtensionSettings, "instanceUrl" | "token">,
  items: readonly CloudBookmarkAiInput[],
  options: {
    locale?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<CloudBookmarkAiBatchOutcome> {
  const baseUrl = normalizeInstanceUrl(settings.instanceUrl);
  if (!baseUrl || !settings.token.trim() || items.length === 0) {
    return {
      results: [],
      creditsCharged: 0,
      remainingBalance: null,
      exhausted: false,
      upgradeUrl: null,
      unsupported: false,
    };
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const locale =
    options.locale ??
    (typeof chrome !== "undefined" ? chrome.i18n?.getUILanguage?.() : undefined) ??
    "en";

  const allResults: CloudBookmarkAiItemResult[] = [];
  let totalCharged = 0;
  let remainingBalance: number | null = null;
  let exhausted = false;
  let upgradeUrl: string | null = null;

  for (let offset = 0; offset < items.length; offset += CLOUD_AI_BATCH_LIMIT) {
    const chunk = items.slice(offset, offset + CLOUD_AI_BATCH_LIMIT);
    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}/api/v1/cloud/ai/bookmark-classify`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          locale,
          items: chunk,
        }),
        signal: AbortSignal.timeout(25_000),
      });
    } catch {
      break;
    }

    if (res.status === 404) {
      return {
        results: allResults,
        creditsCharged: totalCharged,
        remainingBalance,
        exhausted: false,
        upgradeUrl: null,
        unsupported: true,
      };
    }

    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      results?: Array<{ id?: string; categoryKey?: string; summary?: string }>;
      partial?: boolean;
      creditsCharged?: number;
      wallet?: { balance?: number };
      upgradeUrl?: string;
      error?: { code?: string; balance?: number; upgradeUrl?: string };
    } | null;

    if (res.status === 402 || payload?.error?.code === "ai_credits_exhausted") {
      exhausted = true;
      remainingBalance = Math.max(0, Number(payload?.error?.balance ?? 0));
      upgradeUrl =
        payload?.error?.upgradeUrl ??
        payload?.upgradeUrl ??
        `${baseUrl}/_cloud/billing?buy=ai_credits`;
      break;
    }

    if (!res.ok || !payload?.ok || !Array.isArray(payload.results)) {
      // Stop further batches on rate limit, auth failure, or gateway error
      break;
    }

    for (const item of payload.results) {
      if (!item || typeof item.id !== "string" || !item.id) continue;
      const categoryKey: BookmarkCategoryKey =
        typeof item.categoryKey === "string" && VALID_CATEGORY_KEYS.has(item.categoryKey)
          ? (item.categoryKey as BookmarkCategoryKey)
          : "other";
      const summary = typeof item.summary === "string" ? item.summary.trim().slice(0, 120) : "";
      allResults.push({ id: item.id, categoryKey, summary });
    }

    totalCharged += Math.max(0, Number(payload.creditsCharged ?? 0));
    if (typeof payload.wallet?.balance === "number") {
      remainingBalance = Math.max(0, payload.wallet.balance);
    }
    if (typeof payload.upgradeUrl === "string" && payload.upgradeUrl) {
      upgradeUrl = payload.upgradeUrl;
    }
    if (payload.partial || remainingBalance === 0) {
      if (remainingBalance === 0 && offset + CLOUD_AI_BATCH_LIMIT < items.length) {
        exhausted = true;
      }
      break;
    }
  }

  return {
    results: allResults,
    creditsCharged: totalCharged,
    remainingBalance,
    exhausted,
    upgradeUrl,
    unsupported: false,
  };
}
