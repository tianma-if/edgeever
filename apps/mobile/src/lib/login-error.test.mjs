import { describe, expect, test } from "bun:test";
import { ApiRequestError } from "@edgeever/client";
import { formatMobileLoginError, MISSING_MOBILE_SESSION_MESSAGE } from "./login-error.ts";

describe("mobile login error messages", () => {
  test("explains a Cloudflare challenge and preserves its Ray ID", () => {
    const error = new ApiRequestError("Request failed", 403, undefined, undefined, {
      cloudflareMitigated: true,
      isEdgeEverApiError: false,
      rayId: "abc123-NRT",
    });

    expect(formatMobileLoginError(error, "zh-CN")).toContain("Cloudflare 人机验证拦截了登录接口");
    expect(formatMobileLoginError(error, "zh-CN")).toContain("cloudflare_challenge · Ray ID: abc123-NRT");
    expect(formatMobileLoginError(error, "en-US")).toContain("A Cloudflare browser challenge intercepted the login API");
  });

  test("returns localized copy instead of falling back to English", () => {
    expect(formatMobileLoginError(new ApiRequestError("Unauthorized", 401), "pl"))
      .toContain("Nieprawidłowa nazwa użytkownika lub hasło.");
    expect(formatMobileLoginError(new TypeError("Failed to fetch"), "pl"))
      .toContain("Nie można połączyć się z instancją.");
    expect(formatMobileLoginError(new ApiRequestError("Unauthorized", 401), "ja"))
      .toContain("ユーザー名またはパスワードが正しくありません。");
  });

  test("distinguishes credentials, edge security blocks, and EdgeEver 403 responses", () => {
    expect(formatMobileLoginError(new ApiRequestError("Unauthorized", 401), "zh-CN"))
      .toContain("用户名或密码不正确");

    const blocked = new ApiRequestError("Forbidden", 403, undefined, undefined, {
      cloudflareMitigated: false,
      isEdgeEverApiError: false,
      rayId: "def456-SJC",
    });
    expect(formatMobileLoginError(blocked, "zh-CN")).toContain("安全策略拦截");
    expect(formatMobileLoginError(blocked, "zh-CN")).toContain("security_policy_blocked");

    const forbidden = new ApiRequestError("Forbidden", 403, "forbidden", undefined, {
      cloudflareMitigated: false,
      isEdgeEverApiError: true,
    });
    expect(formatMobileLoginError(forbidden, "en-US")).toContain("The instance rejected the login request");
  });

  test("provides actionable network and server messages", () => {
    expect(formatMobileLoginError(new TypeError("Failed to fetch"), "en-US"))
      .toContain("Unable to reach the instance");
    expect(formatMobileLoginError(new ApiRequestError("Unavailable", 503), "zh-CN"))
      .toContain("实例服务异常（HTTP 503）");
  });

  test("keeps the missing mobile session guidance in each language", () => {
    const error = new Error(MISSING_MOBILE_SESSION_MESSAGE);
    expect(formatMobileLoginError(error, "zh-CN"))
      .toBe(`${MISSING_MOBILE_SESSION_MESSAGE}\nmobile_session_missing`);
    expect(formatMobileLoginError(error, "en-US"))
      .toBe("Signed in, but the server did not return a mobile session. Make sure the server is updated to a version that supports app sign-in.\nmobile_session_missing");
    expect(formatMobileLoginError(error, "ja"))
      .toContain("サーバーがモバイルセッションを返しませんでした");
    expect(formatMobileLoginError(error, "pl"))
      .toContain("serwer nie zwrócił sesji mobilnej");
    expect(formatMobileLoginError(new Error("Something else"), "en-US"))
      .toBe("Sign-in failed. Try again later.\nunexpected_login_error");
  });

  test("classifies expo/fetch FetchError transport and TLS failures with sanitized details", () => {
    class FetchError extends Error {
      constructor(message, options) {
        super(`fetch failed: ${message}`);
        if (options?.cause) this.cause = options.cause;
      }
    }

    const tlsReset = new FetchError(
      "Read error: ssl=0x7b4c2a1000: I/O error during system call, Connection reset by peer",
    );
    const tlsResetText = formatMobileLoginError(tlsReset, "zh-CN");
    expect(tlsResetText).toContain("连接在建立或 TLS 握手时被中断");
    expect(tlsResetText).toContain("connection_reset · Read error: I/O error during system call, Connection reset by peer");
    expect(tlsResetText).not.toContain("0x7b4c2a1000");

    const peerClosed = new Error("fetch failed: Connection closed by peer");
    expect(formatMobileLoginError(peerClosed, "en-US")).toContain("connection_reset · Connection closed by peer");

    const timeout = new FetchError("failed to connect to edgeever.example.com/198.51.100.1 (port 80) after 10000ms");
    expect(formatMobileLoginError(timeout, "zh-CN")).toContain("连接实例超时");
    expect(formatMobileLoginError(timeout, "zh-CN")).toContain("network_timeout · failed to connect");

    const certErr = new FetchError(
      "java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.",
    );
    expect(formatMobileLoginError(certErr, "zh-CN")).toContain("HTTPS 证书校验失败");
    expect(formatMobileLoginError(certErr, "zh-CN")).toContain("tls_certificate_error · java.security.cert.CertPathValidatorException");

    const dnsErr = new FetchError('Unable to resolve host "edgeever.invalid": No address associated with hostname');
    expect(formatMobileLoginError(dnsErr, "en-US")).toContain("Could not resolve the instance domain name");
    expect(formatMobileLoginError(dnsErr, "en-US")).toContain("dns_lookup_failed");

    const refused = new FetchError("Failed to connect to /127.0.0.1:8787: ECONNREFUSED (Connection refused)");
    expect(formatMobileLoginError(refused, "zh-CN")).toContain("实例拒绝了连接");
    expect(formatMobileLoginError(refused, "zh-CN")).toContain("connection_refused");

    const cleartext = new FetchError("CLEARTEXT communication to example.com not permitted by network security policy");
    expect(formatMobileLoginError(cleartext, "zh-CN")).toContain("系统阻止了明文 HTTP 连接");
    expect(formatMobileLoginError(cleartext, "zh-CN")).toContain("cleartext_not_permitted");

    const genericOffline = new FetchError("Network is unreachable");
    expect(formatMobileLoginError(genericOffline, "en-US")).toContain("Unable to reach the instance");
    expect(formatMobileLoginError(genericOffline, "en-US")).toContain("network_unreachable · Network is unreachable");

    const secretUrl = new FetchError("Connection reset on https://user:secret@example.com/api/v1/auth/login?token=abc123");
    const secretUrlText = formatMobileLoginError(secretUrl, "en-US");
    expect(secretUrlText).toContain("connection_reset");
    expect(secretUrlText).not.toContain("secret");
    expect(secretUrlText).not.toContain("token=abc123");

    const fromCause = new FetchError("", { cause: new Error("SocketTimeoutException: timeout") });
    expect(formatMobileLoginError(fromCause, "en-US")).toContain("network_timeout · SocketTimeoutException: timeout");
  });
});
