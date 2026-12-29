import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";
import { CloudAccountSettingsCard } from "./CloudAccountSettingsCard";
import { CloudShareDomainCard } from "./CloudShareDomainCard";

const cloud = {
  name: "EdgeEver Cloud",
  planCode: "pro",
  isTrial: false,
  billingUrl: "https://app.edgeever.app/_cloud/billing",
};

const sampleStatus = {
  ok: true,
  account: {
    id: "acc-1",
    email: "alice@example.com",
    marketingConsent: true,
    identities: [
      {
        provider: "google",
        email: "alice@example.com",
        displayName: "Alice",
        linkedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  },
  tenant: {
    id: "ten-1",
    handle: "alice-notes",
    customDomain: null,
    handleChangedAt: null,
    status: "active",
    effectiveStatus: "active",
    planCode: "pro",
    isTrialing: false,
  },
};

describe("cloud settings cards", () => {
  test("CloudAccountSettingsCard renders linked providers and delete account action without redundant controls", async () => {
    const i18n = createInstance();
    await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
    const previousWindow = globalThis.window;
    try {
      globalThis.window = {
        location: { origin: "https://app.edgeever.app" },
        edgeeverDesktop: { isAvailable: false },
        localStorage: { getItem: () => null },
      };
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      queryClient.setQueryData(["cloud", "account-status", cloud.billingUrl], sampleStatus);

      const html = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: ["/settings?tab=account"] },
          createElement(
            I18nextProvider,
            { i18n },
            createElement(
              QueryClientProvider,
              { client: queryClient },
              createElement(CloudAccountSettingsCard, { cloud, onLogout() {} }),
            ),
          ),
        ),
      );
      const doc = parseHTML(html).document;
      const text = doc.querySelector("div")?.textContent ?? html;
      expect(text).toContain(enUS.cloudAccount.title);
      const googleRow = doc.querySelector('[data-identity-provider="google"]');
      const appleRow = doc.querySelector('[data-identity-provider="apple"]');
      const githubRow = doc.querySelector('[data-identity-provider="github"]');
      expect(googleRow?.getAttribute("data-identity-linked")).toBe("true");
      expect(googleRow?.textContent).toContain("Google");
      expect(googleRow?.textContent).toContain("alice@example.com");
      expect(googleRow?.textContent).toContain(enUS.cloudAccount.providerStatusLinked);
      expect(googleRow?.querySelector("button")).toBeNull();
      expect(googleRow?.querySelector("svg")).toBeTruthy();
      expect(appleRow?.getAttribute("data-identity-linked")).toBe("false");
      expect(appleRow?.textContent).toContain("Apple ID");
      expect(appleRow?.textContent).toContain(enUS.cloudAccount.providerStatusUnlinked);
      expect(appleRow?.querySelector("svg")).toBeTruthy();
      expect(githubRow?.getAttribute("data-identity-linked")).toBe("false");
      expect(githubRow?.textContent).toContain("GitHub");
      expect(githubRow?.querySelector("svg")).toBeTruthy();
      const appleLink = appleRow?.querySelector("a");
      expect(appleLink?.getAttribute("href")).toBe(
        "/_cloud/auth/apple/start?mode=link&return_to=%2Fsettings%3Ftab%3Daccount",
      );
      expect(text).not.toContain(enUS.cloudAccount.marketingTitle);
      expect(text).not.toContain(enUS.cloudAccount.exportMetaAction);
      expect(text).not.toContain(enUS.cloudAccount.revokeAllAction);
      expect(text).toContain(enUS.cloudAccount.deleteAction);
      queryClient.clear();
    } finally {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
  });

  test("CloudShareDomainCard renders current handle and disables editing for trialing workspaces", async () => {
    const i18n = createInstance();
    await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
    const previousWindow = globalThis.window;
    try {
      globalThis.window = {
        location: { origin: "https://app.edgeever.app" },
        edgeeverDesktop: { isAvailable: false },
        localStorage: { getItem: () => null },
      };
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      queryClient.setQueryData(["cloud", "account-status", cloud.billingUrl], {
        ...sampleStatus,
        tenant: { ...sampleStatus.tenant, isTrialing: true, effectiveStatus: "trialing" },
      });

      const html = renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(CloudShareDomainCard, { cloud }),
          ),
        ),
      );
      expect(html).toContain("alice-notes.edgeever.link");
      expect(html).toContain(enUS.cloudAccount.handlePaidOnly);
      queryClient.clear();
    } finally {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    }
  });
});
