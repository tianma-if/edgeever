import type { TFunction } from "i18next";
import { ApiRequestError } from "@edgeever/client";

export interface McpActionError {
  message: string;
  showUpgradeLink: boolean;
}

export type McpErrorFallbackKey =
  | "mcp.createTokenError"
  | "mcp.rotateTokenError"
  | "mcp.updateTokenError"
  | "mcp.deleteTokenError"
  | "mcp.loadTokensError"
  | "mcp.loadOAuthGrantsError"
  | "mcp.revokeOAuthGrantError";

const GENERIC_HTTP_MESSAGES = new Set([
  "request failed",
  "bad request",
  "unauthorized",
  "forbidden",
  "not found",
  "conflict",
  "too many requests",
  "internal server error",
  "bad gateway",
  "service unavailable",
  "gateway timeout",
  "insufficient storage",
]);

const isNetworkFailure = (error: unknown): boolean => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("failed to fetch")
      || msg.includes("networkerror")
      || msg.includes("network request failed")
      || msg.includes("load failed")
      || msg.includes("fetch failed")
      || msg.includes("err_network")
      || msg.includes("econnrefused")
    );
  }
  return false;
};

const extractMeaningfulReason = (error: ApiRequestError): string | null => {
  const raw = error.message?.trim();
  if (!raw) return null;
  if (GENERIC_HTTP_MESSAGES.has(raw.toLowerCase())) return null;
  return raw;
};

export const formatMcpActionError = (
  error: unknown,
  t: TFunction,
  fallbackKey: McpErrorFallbackKey,
): McpActionError => {
  if (error instanceof ApiRequestError) {
    switch (error.code) {
      case "api_daily_limit_exceeded":
        return { message: t("mcp.errorApiDailyLimit"), showUpgradeLink: true };
      case "sql_daily_write_limit_exceeded":
        return { message: t("mcp.errorSqlDailyWriteLimit"), showUpgradeLink: true };
      case "db_storage_quota_exceeded":
        return { message: t("mcp.errorDbQuotaExceeded"), showUpgradeLink: true };
      case "storage_quota_exceeded":
        return { message: t("mcp.errorStorageQuotaExceeded"), showUpgradeLink: true };
      case "paid_plan_required":
      case "plan_upgrade_required":
      case "free_plan_restricted":
        return { message: t("mcp.errorPaidPlanRequired"), showUpgradeLink: true };
      case "instance_read_only":
        return { message: t("mcp.errorReadOnly"), showUpgradeLink: true };
      case "maintenance_read_only":
        return { message: t("mcp.errorMaintenanceReadOnly"), showUpgradeLink: false };
      case "tenant_suspended":
        return { message: t("mcp.errorSuspended"), showUpgradeLink: true };
      case "rate_limit_exceeded":
        return {
          message: error.retryAfterSeconds && error.retryAfterSeconds > 0
            ? t("mcp.errorRateLimitedWait", { seconds: error.retryAfterSeconds })
            : t("mcp.errorRateLimited"),
          showUpgradeLink: false,
        };
      case "unauthorized":
        return { message: t("mcp.errorUnauthorized"), showUpgradeLink: false };
      case "mfa_rebind_required":
        return { message: t("mcp.errorMfaRebindRequired"), showUpgradeLink: false };
      default:
        break;
    }

    if (error.status === 401) {
      return { message: t("mcp.errorUnauthorized"), showUpgradeLink: false };
    }
    if (error.status === 402) {
      return { message: t("mcp.errorSuspended"), showUpgradeLink: true };
    }
    if (error.status === 429) {
      return {
        message: error.retryAfterSeconds && error.retryAfterSeconds > 0
          ? t("mcp.errorRateLimitedWait", { seconds: error.retryAfterSeconds })
          : t("mcp.errorRateLimited"),
        showUpgradeLink: false,
      };
    }
    if (error.status === 507) {
      return { message: t("mcp.errorDbQuotaExceeded"), showUpgradeLink: true };
    }

    const reason = extractMeaningfulReason(error);
    if (reason) {
      return {
        message: t("mcp.errorWithReason", { fallback: t(fallbackKey), reason }),
        showUpgradeLink: false,
      };
    }
    return { message: t(fallbackKey), showUpgradeLink: false };
  }

  if (isNetworkFailure(error)) {
    return { message: t("mcp.errorNetwork"), showUpgradeLink: false };
  }

  if (error instanceof Error && error.message.trim()) {
    return {
      message: t("mcp.errorWithReason", { fallback: t(fallbackKey), reason: error.message.trim() }),
      showUpgradeLink: false,
    };
  }

  return { message: t(fallbackKey), showUpgradeLink: false };
};
