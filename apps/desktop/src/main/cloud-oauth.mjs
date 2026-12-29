import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

export const DEFAULT_CLOUD_ORIGIN = "https://app.edgeever.app";
const VALID_PROVIDERS = new Set(["google", "apple", "github"]);
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const DEVICE_ID_RE = /^[a-zA-Z0-9._:-]{16,160}$/;

export const buildDesktopCloudUserAgent = (platform = process.platform) => {
  if (platform === "darwin") return "EdgeEver Desktop (Macintosh; Mac OS X)";
  if (platform === "win32") return "EdgeEver Desktop (Windows NT)";
  if (platform === "linux") return "EdgeEver Desktop (Linux)";
  return "EdgeEver Desktop";
};

export const getOrCreateDesktopDeviceId = async (userDataDir) => {
  const filePath = join(userDataDir, "cloud-device-id");
  try {
    const existing = (await readFile(filePath, "utf8")).trim();
    if (DEVICE_ID_RE.test(existing)) return existing;
  } catch {}
  const next = `desktop-${randomBytes(16).toString("hex")}`;
  try {
    await mkdir(userDataDir, { recursive: true });
    await writeFile(filePath, `${next}\n`, { encoding: "utf8", mode: 0o600 });
  } catch {}
  return next;
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

const isZhLocale = (locale) => typeof locale === "string" && locale.toLowerCase().includes("zh");

const renderCallbackHtml = ({ ok, title, detail, locale }) => {
  const isZh = isZhLocale(locale);
  return `<!doctype html>
<html lang="${isZh ? "zh-CN" : "en"}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)} · EdgeEver</title>
  <style>
    :root {
      --bg: #f7f8fa;
      --surface: #ffffff;
      --border: #e4e7ec;
      --text: #2a3037;
      --muted: #525b66;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #141619;
        --surface: #1c1f24;
        --border: #2e333c;
        --text: #eceff3;
        --muted: #a5aeb9;
      }
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; min-height: 100%;
      background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, ui-sans-serif, system-ui, sans-serif;
      display: flex; align-items: center; justify-content: center;
      padding: 24px 16px;
    }
    .card {
      width: 100%; max-width: 400px; text-align: center;
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 16px; padding: 28px 24px;
      box-shadow: 0 12px 32px rgba(42, 48, 55, 0.08);
    }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 650; }
    p { margin: 0; font-size: 13.5px; color: var(--muted); line-height: 1.55; }
  </style>
</head>
<body>
  <main class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(detail)}</p>
  </main>
  ${ok ? "<script>setTimeout(function(){try{window.close();}catch(_){}}, 1200);</script>" : ""}
</body>
</html>`;
};

const safeEqual = (a, b) => {
  const bufA = Buffer.from(String(a ?? ""), "utf8");
  const bufB = Buffer.from(String(b ?? ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
};

const normalizeCloudOrigin = (raw) => {
  const candidate = (typeof raw === "string" && raw.trim() ? raw.trim() : DEFAULT_CLOUD_ORIGIN).replace(/\/+$/, "");
  const parsed = new URL(candidate);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Cloud OAuth origin must use HTTP(S)");
  }
  return parsed.origin;
};

export const createDesktopCloudOAuthManager = ({
  openExternal,
  fetchImpl = fetch,
  focusMainWindow = () => {},
  cloudOrigin = process.env.EDGE_EVER_DESKTOP_CLOUD_ORIGIN || DEFAULT_CLOUD_ORIGIN,
  getLocale = () => "en-US",
  getDeviceId = null,
  platform = process.platform,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) => {
  const origin = normalizeCloudOrigin(cloudOrigin);
  let active = null;

  const cleanupActive = (settlement) => {
    const current = active;
    if (!current) return;
    active = null;
    clearTimeout(current.timer);
    try {
      current.server.close();
    } catch {}
    if (settlement) current.resolve(settlement);
  };

  const start = async ({ provider, locale } = {}) => {
    const normalizedProvider = typeof provider === "string" ? provider.trim().toLowerCase() : "";
    if (normalizedProvider && !VALID_PROVIDERS.has(normalizedProvider)) {
      return { ok: false, code: "invalid_provider", message: "Unsupported sign-in provider." };
    }

    // Cancel any previous pending browser sign-in cleanly before starting a new one.
    if (active) {
      cleanupActive({ ok: false, code: "oauth_cancelled" });
    }

    const effectiveLocale = typeof locale === "string" && locale.trim() ? locale.trim() : getLocale();
    const isZh = isZhLocale(effectiveLocale);
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
    const state = randomBytes(24).toString("base64url");

    let resolveAttempt;
    const promise = new Promise((resolve) => {
      resolveAttempt = resolve;
    });

    let redirectUri = "";
    const server = createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
        if (req.method !== "GET" || reqUrl.pathname !== "/callback") {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }

        const returnedState = reqUrl.searchParams.get("state") || "";
        if (!safeEqual(returnedState, state)) {
          res.writeHead(400, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          res.end(
            renderCallbackHtml({
              ok: false,
              locale: effectiveLocale,
              title: isZh ? "登录校验失败" : "Sign-in verification failed",
              detail: isZh
                ? "状态参数不匹配，请返回 EdgeEver 桌面端重新发起登录。"
                : "Invalid sign-in state. Please return to EdgeEver Desktop and try again.",
            }),
          );
          return;
        }

        const returnedError = (reqUrl.searchParams.get("error") || "").trim();
        const code = (reqUrl.searchParams.get("code") || "").trim();

        if (returnedError || !code) {
          const cancelled = returnedError === "access_denied";
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          res.end(
            renderCallbackHtml({
              ok: false,
              locale: effectiveLocale,
              title: cancelled
                ? isZh ? "已取消登录" : "Sign-in cancelled"
                : isZh ? "登录未完成" : "Sign-in incomplete",
              detail: isZh
                ? "你可以关闭此页面并返回 EdgeEver 桌面端。"
                : "You can close this tab and return to EdgeEver Desktop.",
            }),
          );
          focusMainWindow();
          cleanupActive({
            ok: false,
            code: cancelled ? "oauth_cancelled" : returnedError || "oauth_failed",
          });
          return;
        }

        const rawDeviceId = typeof getDeviceId === "function"
          ? await Promise.resolve(getDeviceId()).catch(() => null)
          : null;
        const deviceId = typeof rawDeviceId === "string" && DEVICE_ID_RE.test(rawDeviceId.trim())
          ? rawDeviceId.trim()
          : null;

        const exchangeRes = await fetchImpl(`${origin}/_cloud/auth/native/exchange`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": buildDesktopCloudUserAgent(platform),
          },
          body: JSON.stringify({
            code,
            codeVerifier,
            redirectUri,
            ...(deviceId ? { deviceId } : {}),
          }),
        });

        const payload = await exchangeRes.json().catch(() => null);
        if (
          !exchangeRes.ok ||
          !payload ||
          payload.ok !== true ||
          typeof payload.sessionToken !== "string" ||
          !payload.sessionToken.trim() ||
          typeof payload.instanceUrl !== "string" ||
          !payload.instanceUrl.trim()
        ) {
          const errCode = typeof payload?.error === "string" ? payload.error : "oauth_exchange_failed";
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          res.end(
            renderCallbackHtml({
              ok: false,
              locale: effectiveLocale,
              title: isZh ? "登录失败" : "Sign-in failed",
              detail: isZh
                ? "无法完成凭证交换，请返回 EdgeEver 桌面端重试。"
                : "Could not complete sign-in. Please return to EdgeEver Desktop and try again.",
            }),
          );
          focusMainWindow();
          cleanupActive({ ok: false, code: errCode });
          return;
        }

        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(
          renderCallbackHtml({
            ok: true,
            locale: effectiveLocale,
            title: isZh ? "登录成功" : "Signed in",
            detail: isZh
              ? "正在返回 EdgeEver 桌面端，你可以关闭此页面。"
              : "Returning to EdgeEver Desktop. You can close this tab.",
          }),
        );
        focusMainWindow();
        cleanupActive({
          ok: true,
          instanceUrl: payload.instanceUrl.trim().replace(/\/+$/, ""),
          sessionToken: payload.sessionToken.trim(),
        });
      } catch (error) {
        try {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Sign-in error");
        } catch {}
        focusMainWindow();
        cleanupActive({
          ok: false,
          code: "oauth_exchange_failed",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });

    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          server.removeListener("error", reject);
          resolve();
        });
      });
    } catch (error) {
      try { server.close(); } catch {}
      return {
        ok: false,
        code: "oauth_loopback_failed",
        message: error instanceof Error ? error.message : String(error),
      };
    }

    const address = server.address();
    const port = address && typeof address === "object" ? address.port : 0;
    if (!port) {
      try { server.close(); } catch {}
      return { ok: false, code: "oauth_loopback_failed" };
    }

    redirectUri = `http://127.0.0.1:${port}/callback`;
    const authUrl = new URL("/_cloud/auth/native/start", origin);
    authUrl.searchParams.set("client", "desktop");
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("state", state);
    if (normalizedProvider) authUrl.searchParams.set("provider", normalizedProvider);
    if (effectiveLocale) authUrl.searchParams.set("locale", effectiveLocale);

    const timer = setTimeout(() => {
      cleanupActive({ ok: false, code: "oauth_timeout" });
    }, timeoutMs);
    timer.unref?.();

    active = {
      server,
      timer,
      authUrl: authUrl.toString(),
      resolve: resolveAttempt,
    };

    try {
      await openExternal(active.authUrl);
    } catch (error) {
      cleanupActive({
        ok: false,
        code: "oauth_browser_failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }

    return promise;
  };

  const reopen = async () => {
    if (!active?.authUrl) return { ok: false };
    await openExternal(active.authUrl);
    return { ok: true };
  };

  const cancel = () => {
    if (!active) return { ok: true };
    cleanupActive({ ok: false, code: "oauth_cancelled" });
    return { ok: true };
  };

  const dispose = () => {
    cleanupActive({ ok: false, code: "oauth_cancelled" });
  };

  return { start, reopen, cancel, dispose };
};
