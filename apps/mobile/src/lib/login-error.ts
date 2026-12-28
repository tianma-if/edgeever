import { ApiRequestError } from "@edgeever/client/mobile";
import { translateMobileText, getMobileCatalog, formatMobileCopy, type MobileLocale } from "./mobile-locale";

export type MobileLoginLocale = MobileLocale;

export const MISSING_MOBILE_SESSION_MESSAGE = "登录成功但服务端没有返回移动端会话。请确认服务端已更新到支持 App 登录的版本。";

const MAX_TRANSPORT_DETAIL_LENGTH = 140;

const appendDiagnostics = (
  message: string,
  diagnosticCode: string,
  options?: { rayId?: string; detail?: string },
) => {
  const parts = [diagnosticCode];
  if (options?.rayId) {
    parts.push(`Ray ID: ${options.rayId}`);
  }
  if (options?.detail) {
    parts.push(options.detail);
  }
  return `${message}\n${parts.join(" · ")}`;
};

const GENERIC_TRANSPORT_MESSAGES = new Set([
  "failed to fetch",
  "network request failed",
  "load failed",
  "fetch failed",
]);

const collectErrorText = (error: unknown, depth = 0): string[] => {
  if (depth > 2 || !(error instanceof Error)) {
    return [];
  }
  const messages: string[] = [];
  if (error.message.trim()) {
    messages.push(error.message.trim());
  }
  const cause = (error as Error & { cause?: unknown }).cause;
  if (cause && cause !== error) {
    messages.push(...collectErrorText(cause, depth + 1));
  }
  return messages;
};

const isTransportError = (error: unknown): error is Error => {
  if (error instanceof TypeError) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === "FetchError" || error.constructor?.name === "FetchError") {
    return true;
  }
  return /^fetch failed(?::|\b)/i.test(error.message.trim());
};

const sanitizeTransportDetail = (raw: string): string | undefined => {
  let detail = raw
    .replace(/^fetch failed:\s*/i, "")
    .replace(/\bssl=0x[0-9a-f]+:\s*/gi, "")
    .replace(/\b0x[0-9a-f]{6,}\b/gi, "<ptr>")
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1")
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]*/gi, "$1")
    .replace(/\s+/g, " ")
    .trim();

  if (!detail || GENERIC_TRANSPORT_MESSAGES.has(detail.toLowerCase())) {
    return undefined;
  }

  if (detail.length > MAX_TRANSPORT_DETAIL_LENGTH) {
    detail = `${detail.slice(0, MAX_TRANSPORT_DETAIL_LENGTH - 1).trimEnd()}…`;
  }

  return detail;
};

type TransportErrorKind =
  | { key: "cleartextNotPermitted"; code: "cleartext_not_permitted" }
  | { key: "tlsCertificateError"; code: "tls_certificate_error" }
  | { key: "networkTimeout"; code: "network_timeout" }
  | { key: "dnsLookupFailed"; code: "dns_lookup_failed" }
  | { key: "connectionRefused"; code: "connection_refused" }
  | { key: "connectionReset"; code: "connection_reset" }
  | { key: "unreachable"; code: "network_unreachable" };

const classifyTransportError = (combinedText: string): TransportErrorKind => {
  if (/\bcleartext\b/i.test(combinedText)) {
    return { key: "cleartextNotPermitted", code: "cleartext_not_permitted" };
  }
  if (
    /certpathvalidatorexception|trust anchor|certificateexception|sslpeerunverifiedexception|hostname\b.*not verified|certificate verify failed|unable to get local issuer certificate|self[- ]signed|certificate.*(?:expired|not yet valid|invalid|untrusted)|pkix path|unknown_certificate_verification_error|cert_has_expired|depth_zero_self_signed_cert|unable_to_verify_leaf_signature/i.test(
      combinedText,
    )
  ) {
    return { key: "tlsCertificateError", code: "tls_certificate_error" };
  }
  if (
    /sockettimeoutexception|\btimed out\b|\btimeout\b|\betimedout\b|failed to connect to .* after \d+\s*ms/i.test(
      combinedText,
    )
  ) {
    return { key: "networkTimeout", code: "network_timeout" };
  }
  if (
    /unknownhostexception|unable to resolve host|no address associated with hostname|\benotfound\b|\beai_again\b|\beai_nodata\b|dns lookup failed/i.test(
      combinedText,
    )
  ) {
    return { key: "dnsLookupFailed", code: "dns_lookup_failed" };
  }
  if (/\beconnrefused\b|connection refused/i.test(combinedText)) {
    return { key: "connectionRefused", code: "connection_refused" };
  }
  if (
    /connection reset|\beconnreset\b|connection closed by peer|eofexception|unexpected end of stream|unexpected eof|sslhandshakeexception|sslprotocolexception|sslexception|i\/o error during system call|software caused connection abort|broken pipe|\bepipe\b|\beconnaborted\b|handshake failed|socket closed|stream was reset/i.test(
      combinedText,
    )
  ) {
    return { key: "connectionReset", code: "connection_reset" };
  }
  return { key: "unreachable", code: "network_unreachable" };
};

export const formatMobileLoginError = (error: unknown, locale: MobileLoginLocale) => {
  if (error instanceof ApiRequestError) {
    const rayId = error.responseDiagnostics?.rayId;
    const diagnosticOptions = rayId ? { rayId } : undefined;

    if (error.responseDiagnostics?.cloudflareMitigated) {
      return appendDiagnostics(
        getMobileCatalog(locale).mobile.login.cloudflareChallenge,
        "cloudflare_challenge",
        diagnosticOptions,
      );
    }
    if (error.code === "auth_not_configured") {
      return appendDiagnostics(
        getMobileCatalog(locale).mobile.login.authNotConfigured,
        "auth_not_configured",
        diagnosticOptions,
      );
    }
    if (error.code === "database_not_ready") {
      return appendDiagnostics(
        getMobileCatalog(locale).mobile.login.databaseNotReady,
        "database_not_ready",
        diagnosticOptions,
      );
    }
    if (error.code === "password_hash_invalid") {
      return appendDiagnostics(
        getMobileCatalog(locale).mobile.login.invalidPasswordConfig,
        "password_hash_invalid",
        diagnosticOptions,
      );
    }
    if (error.code === "login_rate_limited" || error.status === 429) {
      return appendDiagnostics(
        getMobileCatalog(locale).mobile.login.rateLimited,
        "login_rate_limited",
        diagnosticOptions,
      );
    }
    if (error.code === "unauthorized" || error.status === 401) {
      return appendDiagnostics(
        getMobileCatalog(locale).mobile.login.invalidCredentials,
        "invalid_credentials",
        diagnosticOptions,
      );
    }
    if (error.status === 404) {
      return appendDiagnostics(
        getMobileCatalog(locale).mobile.login.apiNotFound,
        "edgeever_api_not_found",
        diagnosticOptions,
      );
    }
    if (error.status === 402 || error.code === "tenant_suspended") {
      return appendDiagnostics(
        translateMobileText("当前工作区已暂停，请查收发送至注册邮箱的通知以了解账号状态。", locale),
        "tenant_suspended",
        diagnosticOptions,
      );
    }
    if (error.status === 410 || error.code === "tenant_deleted") {
      return appendDiagnostics(
        translateMobileText("当前工作区不可用。", locale),
        "tenant_deleted",
        diagnosticOptions,
      );
    }
    if (error.status === 403) {
      const isEdgeEverApiError = error.responseDiagnostics?.isEdgeEverApiError;
      return appendDiagnostics(
        isEdgeEverApiError
          ? getMobileCatalog(locale).mobile.login.loginRejected
          : getMobileCatalog(locale).mobile.login.securityPolicyBlocked,
        isEdgeEverApiError ? error.code || "http_403" : "security_policy_blocked",
        diagnosticOptions,
      );
    }
    if (error.status >= 500) {
      return appendDiagnostics(
        formatMobileCopy(getMobileCatalog(locale).mobile.login.serverError, { status: error.status }),
        `http_${error.status}`,
        diagnosticOptions,
      );
    }
    return appendDiagnostics(
      formatMobileCopy(getMobileCatalog(locale).mobile.login.requestRejected, { status: error.status }),
      error.code || `http_${error.status}`,
      diagnosticOptions,
    );
  }

  if (error instanceof Error && error.message === MISSING_MOBILE_SESSION_MESSAGE) {
    return appendDiagnostics(translateMobileText(error.message, locale), "mobile_session_missing");
  }

  if (isTransportError(error)) {
    const messages = collectErrorText(error);
    const combinedText = messages.join(" ");
    const classification = classifyTransportError(combinedText);
    const detail = messages.map(sanitizeTransportDetail).find(Boolean);
    return appendDiagnostics(
      getMobileCatalog(locale).mobile.login[classification.key],
      classification.code,
      detail ? { detail } : undefined,
    );
  }

  if (error instanceof SyntaxError) {
    return appendDiagnostics(
      getMobileCatalog(locale).mobile.login.invalidResponse,
      "invalid_instance_response",
    );
  }

  return appendDiagnostics(
    getMobileCatalog(locale).mobile.login.failed,
    "unexpected_login_error",
  );
};
