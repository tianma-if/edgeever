import type { CloudInstanceInfo, CloudPromoInfo } from "@edgeever/shared";
import type { Bindings } from "./api-context";
import { AppError } from "./app-error";
import type { DatabaseAdapter } from "./storage-contract";

export const normalizeHttpOrigin = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

export const normalizeHttpUrl = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
};

const isFalseFlag = (value: string | undefined): boolean => {
  const normalized = value?.trim().toLowerCase();
  return normalized === "false" || normalized === "0" || normalized === "no";
};

const isTrueFlag = (value: string | undefined): boolean => {
  const normalized = value?.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
};

export const parsePositiveIntegerEnv = (value: string | undefined): number | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
  return parsed;
};

export const getPublicShareOrigin = (env: Pick<Bindings, "EDGE_EVER_PUBLIC_SHARE_ORIGIN">): string | null =>
  normalizeHttpOrigin(env.EDGE_EVER_PUBLIC_SHARE_ORIGIN);

export const isPublicSharingEnabled = (env: Pick<Bindings, "EDGE_EVER_PUBLIC_SHARING_ENABLED">): boolean =>
  !isFalseFlag(env.EDGE_EVER_PUBLIC_SHARING_ENABLED);

export const getPublicShareReportUrl = (env: Pick<Bindings, "EDGE_EVER_PUBLIC_SHARE_REPORT_URL">): string | null =>
  normalizeHttpUrl(env.EDGE_EVER_PUBLIC_SHARE_REPORT_URL);

export const isInstanceReadOnly = (env: Pick<Bindings, "EDGE_EVER_READ_ONLY">): boolean =>
  isTrueFlag(env.EDGE_EVER_READ_ONLY);

export const isExternalObjectStorageAllowed = (
  env: Pick<Bindings, "EDGE_EVER_ALLOW_EXTERNAL_OBJECT_STORAGE">,
): boolean => !isFalseFlag(env.EDGE_EVER_ALLOW_EXTERNAL_OBJECT_STORAGE);

export const getStorageQuotaBytes = (env: Pick<Bindings, "EDGE_EVER_STORAGE_QUOTA_BYTES">): number | null =>
  parsePositiveIntegerEnv(env.EDGE_EVER_STORAGE_QUOTA_BYTES);

export const getMaxUploadBytes = (
  env: Pick<Bindings, "EDGE_EVER_MAX_UPLOAD_BYTES">,
  fallbackMaxBytes: number,
): number => {
  const configured = parsePositiveIntegerEnv(env.EDGE_EVER_MAX_UPLOAD_BYTES);
  if (!configured) return fallbackMaxBytes;
  return Math.min(configured, fallbackMaxBytes);
};

export const getMaxUsers = (env: Pick<Bindings, "EDGE_EVER_MAX_USERS">): number | null =>
  parsePositiveIntegerEnv(env.EDGE_EVER_MAX_USERS);

export const getInstanceUsedStorageBytes = async (db: DatabaseAdapter): Promise<number> => {
  const row = await db.prepare(
    `SELECT COALESCE(SUM(byte_size), 0) AS total_bytes FROM resources WHERE is_deleted = 0`,
  ).first<{ total_bytes: number }>();
  let publishBytes = 0;
  try {
    const publishRow = await db.prepare(
      `SELECT COALESCE(SUM(byte_size), 0) AS total_bytes FROM publish_images`,
    ).first<{ total_bytes: number }>();
    publishBytes = Number(publishRow?.total_bytes ?? 0);
  } catch {
    // Legacy schemas before migration 0094 have no publish_images table.
  }
  return Number(row?.total_bytes ?? 0) + publishBytes;
};

export const assertInstanceUploadAllowed = async (
  env: Bindings,
  incomingBytes: number,
  fallbackMaxBytes: number,
  deltaBytes: number = incomingBytes,
): Promise<void> => {
  const effectiveMaxUpload = getMaxUploadBytes(env, fallbackMaxBytes);
  if (incomingBytes > effectiveMaxUpload) {
    throw new AppError(
      "upload_too_large",
      `File exceeds the maximum upload size of ${effectiveMaxUpload} bytes.`,
      413,
    );
  }

  const quotaBytes = getStorageQuotaBytes(env);
  if (quotaBytes !== null && deltaBytes > 0) {
    const usedBytes = await getInstanceUsedStorageBytes(env.storage.db);
    if (usedBytes + deltaBytes > quotaBytes) {
      throw new AppError(
        "storage_quota_exceeded",
        `Storage quota exceeded (${usedBytes} / ${quotaBytes} bytes used).`,
        413,
      );
    }
  }
};

export const buildPublicShareReportHref = (
  reportBaseUrl: string | null | undefined,
  pageUrl: string,
): string | null => {
  const base = normalizeHttpUrl(reportBaseUrl);
  if (!base) return null;
  const target = new URL(base);
  target.searchParams.set("url", pageUrl);
  return target.toString();
};

export const isManagedCloudEdition = (env: Pick<Bindings, "EDGE_EVER_EDITION">): boolean =>
  env.EDGE_EVER_EDITION?.trim().toLowerCase() === "cloud";

export const getCloudDisplayName = (
  env: Pick<Bindings, "EDGE_EVER_EDITION" | "EDGE_EVER_CLOUD_NAME">,
): string | null => {
  if (!isManagedCloudEdition(env)) return null;
  const trimmed = env.EDGE_EVER_CLOUD_NAME?.trim();
  return trimmed || "EdgeEver Cloud";
};

export const normalizeBillingUrl = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  return normalizeHttpUrl(trimmed);
};

export const normalizeIsoTimestamp = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
};

export const normalizeCloudPromo = (
  env: Pick<
    Bindings,
    | "EDGE_EVER_CLOUD_PROMO_DISCOUNT_PERCENT"
    | "EDGE_EVER_CLOUD_PROMO_CAMPAIGN"
    | "EDGE_EVER_CLOUD_PROMO_ENDS_AT"
  >,
  nowMs: number = Date.now(),
): CloudPromoInfo | null => {
  const rawPct = env.EDGE_EVER_CLOUD_PROMO_DISCOUNT_PERCENT?.trim();
  if (!rawPct) return null;
  const parsedPct = Number.parseInt(rawPct, 10);
  if (!Number.isFinite(parsedPct) || parsedPct < 1 || parsedPct > 90) return null;

  const rawEndsAt = env.EDGE_EVER_CLOUD_PROMO_ENDS_AT?.trim() || null;
  let endsAt: string | null = null;
  if (rawEndsAt) {
    endsAt = normalizeIsoTimestamp(rawEndsAt);
    if (!endsAt) return null;
    if (nowMs > Date.parse(endsAt)) return null;
  }

  const rawCampaign = env.EDGE_EVER_CLOUD_PROMO_CAMPAIGN?.trim().toLowerCase() || null;
  const campaign = rawCampaign && /^[a-z0-9_-]{1,40}$/.test(rawCampaign) ? rawCampaign : "seasonal";

  return {
    campaign,
    discountPercent: parsedPct,
    ...(endsAt ? { endsAt } : {}),
  };
};

export const getCloudInstanceInfo = (
  env: Pick<
    Bindings,
    | "EDGE_EVER_EDITION"
    | "EDGE_EVER_CLOUD_NAME"
    | "EDGE_EVER_CLOUD_PLAN"
    | "EDGE_EVER_CLOUD_TRIAL"
    | "EDGE_EVER_CLOUD_TRIAL_ENDS_AT"
    | "EDGE_EVER_CLOUD_BILLING_URL"
    | "EDGE_EVER_CLOUD_PROMO_DISCOUNT_PERCENT"
    | "EDGE_EVER_CLOUD_PROMO_CAMPAIGN"
    | "EDGE_EVER_CLOUD_PROMO_ENDS_AT"
  >,
): CloudInstanceInfo | null => {
  const name = getCloudDisplayName(env);
  if (!name) return null;
  const planCode = env.EDGE_EVER_CLOUD_PLAN?.trim().toLowerCase() || null;
  const isTrial = isTrueFlag(env.EDGE_EVER_CLOUD_TRIAL);
  const trialEndsAt = isTrial ? normalizeIsoTimestamp(env.EDGE_EVER_CLOUD_TRIAL_ENDS_AT) : null;
  const billingUrl = normalizeBillingUrl(env.EDGE_EVER_CLOUD_BILLING_URL);
  const promo = normalizeCloudPromo(env);
  return {
    name,
    ...(planCode ? { planCode } : {}),
    ...(isTrial ? { isTrial: true } : {}),
    ...(trialEndsAt ? { trialEndsAt } : {}),
    ...(billingUrl ? { billingUrl } : {}),
    ...(promo ? { promo } : {}),
  };
};
