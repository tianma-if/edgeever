import { afterEach, describe, expect, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { ApiRequestError } from "@edgeever/client";
import { enUS, zhCN } from "@edgeever/shared/i18n";
import { api } from "@/lib/api";
import { formatMcpActionError } from "./mcp-error.ts";
import { McpConfigCard } from "./McpConfigCard.tsx";

const globals = ["window", "document", "localStorage", "location", "edgeeverDesktop", "Event", "Node", "HTMLElement", "IS_REACT_ACT_ENVIRONMENT"];
const originals = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const originalApiMethods = {
  listApiTokens: api.listApiTokens,
  listMcpOAuthGrants: api.listMcpOAuthGrants,
  listNotebooks: api.listNotebooks,
  createApiToken: api.createApiToken,
};
let root;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  Object.assign(api, originalApiMethods);
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

const createI18n = async (lng = "zh-CN") => {
  const i18n = createInstance();
  await i18n.init({
    lng,
    resources: {
      "zh-CN": { translation: zhCN },
      "en-US": { translation: enUS },
    },
  });
  return i18n;
};

const flushMicrotasks = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
};

const mountCard = async ({ props = {}, lng = "zh-CN" } = {}) => {
  const { window } = parseHTML("<!DOCTYPE html><html><body><div id='root'></div></body></html>");
  const storage = new Map();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => { storage.set(key, String(value)); },
      removeItem: (key) => { storage.delete(key); },
      clear: () => { storage.clear(); },
    },
  });
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: { origin: "https://app.edgeever.app", href: "https://app.edgeever.app/settings?tab=mcp" },
  });
  Object.defineProperty(window, "edgeeverDesktop", {
    configurable: true,
    writable: true,
    value: { isAvailable: false },
  });
  for (const [key, value] of [
    ["window", window],
    ["document", window.document],
    ["localStorage", window.localStorage],
    ["Event", window.Event],
    ["Node", window.Node],
    ["HTMLElement", window.HTMLElement],
    ["IS_REACT_ACT_ENVIRONMENT", true],
  ]) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }

  const i18n = await createI18n(lng);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const container = window.document.getElementById("root");
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(McpConfigCard, props),
        ),
      ),
    );
  });
  await flushMicrotasks();
  return { container, queryClient, window };
};

describe("formatMcpActionError", () => {
  test("maps cloud quota, plan, read-only, rate-limit, auth, and network errors to clear localized messages", async () => {
    const i18n = await createI18n("zh-CN");
    const t = i18n.t.bind(i18n);

    expect(
      formatMcpActionError(
        new ApiRequestError("Daily API request limit reached", 429, "api_daily_limit_exceeded"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorApiDailyLimit,
      showUpgradeLink: true,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Daily DB write limit reached", 429, "sql_daily_write_limit_exceeded"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorSqlDailyWriteLimit,
      showUpgradeLink: true,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("DB limit reached", 507, "db_storage_quota_exceeded"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorDbQuotaExceeded,
      showUpgradeLink: true,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Paid plan required", 403, "paid_plan_required"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorPaidPlanRequired,
      showUpgradeLink: true,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Read only", 403, "instance_read_only"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorReadOnly,
      showUpgradeLink: true,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Maintenance", 503, "maintenance_read_only"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorMaintenanceReadOnly,
      showUpgradeLink: false,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Suspended", 402, "tenant_suspended"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorSuspended,
      showUpgradeLink: true,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Too many requests", 429, "rate_limit_exceeded", undefined, undefined, 45),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: "请求过于频繁，请 45 秒后重试。",
      showUpgradeLink: false,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Unauthorized", 401, "unauthorized"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: zhCN.mcp.errorUnauthorized,
      showUpgradeLink: false,
    });

    expect(
      formatMcpActionError(
        new ApiRequestError("Token scope is not supported.", 400, "bad_request"),
        t,
        "mcp.createTokenError",
      ),
    ).toEqual({
      message: `${zhCN.mcp.createTokenError}（Token scope is not supported.）`,
      showUpgradeLink: false,
    });

    expect(
      formatMcpActionError(new TypeError("Failed to fetch"), t, "mcp.createTokenError"),
    ).toEqual({
      message: zhCN.mcp.errorNetwork,
      showUpgradeLink: false,
    });
  });
});

describe("McpConfigCard feedback UI", () => {
  test("displays explicit error alert and upgrade link when Free user token creation fails", async () => {
    api.listApiTokens = async () => ({ apiTokens: [], availableScopes: ["read:memos", "write:memos"] });
    api.listMcpOAuthGrants = async () => ({ grants: [] });
    api.listNotebooks = async () => ({ notebooks: [] });
    api.createApiToken = async () => {
      throw new ApiRequestError("Daily API limit reached", 429, "api_daily_limit_exceeded");
    };

    const { container } = await mountCard({
      props: {
        cloud: {
          name: "EdgeEver",
          planCode: "free",
          isTrial: false,
          billingUrl: "https://app.edgeever.app/_cloud/billing",
        },
      },
    });

    const form = container.querySelector("form");
    expect(form).toBeTruthy();
    await act(async () => {
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    const alert = container.querySelector('[data-mcp-create-error="true"]');
    expect(alert).toBeTruthy();
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain(zhCN.mcp.errorApiDailyLimit);
    const upgradeLink = alert.querySelector("a");
    expect(upgradeLink).toBeTruthy();
    expect(upgradeLink.getAttribute("href")).toBe("/_cloud/billing");
    expect(upgradeLink.textContent).toContain(zhCN.mcp.upgradePlanCta);
  });

  test("displays explicit success status when token creation succeeds", async () => {
    api.listApiTokens = async () => ({ apiTokens: [], availableScopes: ["read:memos", "write:memos"] });
    api.listMcpOAuthGrants = async () => ({ grants: [] });
    api.listNotebooks = async () => ({ notebooks: [] });
    api.createApiToken = async (payload) => ({
      token: "eev_secret_123",
      apiToken: {
        id: "tok_1",
        name: payload.name,
        token: "eev_secret_123",
        scopes: payload.scopes,
        notebookAccess: null,
        notebookAccessLevel: "read",
        lastUsedAt: null,
        expiresAt: null,
        isRevoked: false,
        createdAt: "2027-01-01T00:00:00.000Z",
      },
    });

    const { container } = await mountCard();
    const form = container.querySelector("form");
    await act(async () => {
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();

    expect(container.querySelector('[data-mcp-create-error="true"]')).toBeNull();
    const success = container.querySelector('[data-mcp-create-success="true"]');
    expect(success).toBeTruthy();
    expect(success.getAttribute("role")).toBe("status");
    expect(success.textContent).toContain("已创建");
  });

  test("displays load error alert with retry button instead of empty state when token list fails to load", async () => {
    api.listApiTokens = async () => {
      throw new ApiRequestError("Daily API limit reached", 429, "api_daily_limit_exceeded");
    };
    api.listMcpOAuthGrants = async () => ({ grants: [] });
    api.listNotebooks = async () => ({ notebooks: [] });

    const { container } = await mountCard();
    const alert = container.querySelector('[data-mcp-tokens-error="true"]');
    expect(alert).toBeTruthy();
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain(zhCN.mcp.errorApiDailyLimit);
    expect(alert.textContent).toContain(zhCN.mcp.retry);
    expect(container.textContent).not.toContain(zhCN.mcp.emptyTokens);
  });

  test("displays read-only notice and disables create button when workspace is read-only", async () => {
    api.listApiTokens = async () => ({ apiTokens: [], availableScopes: ["read:memos"] });
    api.listMcpOAuthGrants = async () => ({ grants: [] });
    api.listNotebooks = async () => ({ notebooks: [] });

    const { container } = await mountCard({
      props: {
        readOnly: true,
        cloud: {
          name: "EdgeEver",
          planCode: "free",
          isTrial: false,
          billingUrl: "https://app.edgeever.app/_cloud/billing",
        },
      },
    });

    expect(container.textContent).toContain(zhCN.mcp.readOnlyNotice);
    const submitBtn = container.querySelector('form button[type="submit"]');
    expect(submitBtn?.hasAttribute("disabled")).toBe(true);
  });
});
