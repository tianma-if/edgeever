import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";
import { ObjectStorageCard } from "./ObjectStorageCard";

const createSeededQueryClient = (provider = "builtin") => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  queryClient.setQueryData(["instance-object-storage"], {
    settings: {
      id: provider === "s3" ? "s3" : "builtin",
      provider,
      displayName: provider === "s3" ? "My S3" : "Built-in storage",
      endpoint: provider === "s3" ? "https://s3.example.com" : null,
      region: provider === "s3" ? "us-east-1" : null,
      bucket: provider === "s3" ? "notes" : null,
      accessKeyId: provider === "s3" ? "AKIA" : null,
      hasSecretAccessKey: provider === "s3",
      forcePathStyle: true,
      objectPrefix: "",
      encryptionConfigured: true,
      updatedAt: "2026-12-25T00:00:00.000Z",
    },
    externalSettings: null,
  });
  return queryClient;
};

const renderCard = async (props, provider = "builtin") => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const queryClient = createSeededQueryClient(provider);
  const html = renderToStaticMarkup(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ObjectStorageCard, { demoMode: false, ...props }),
      ),
    ),
  );
  return parseHTML(html).document;
};

test("locks third-party OSS on cloud trial/pro workspaces and shows an Ultra upgrade CTA", async () => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    location: { origin: "https://app.edgeever.app" },
    edgeeverDesktop: { isAvailable: false },
  };
  try {
    const doc = await renderCard({
      allowExternalObjectStorage: false,
      cloud: {
        name: "EdgeEver",
        planCode: "pro",
        isTrial: true,
        billingUrl: "https://app.edgeever.app/_cloud/billing",
      },
    });
    const s3Button = doc.querySelector('button[data-provider="s3"]');
    expect(s3Button?.hasAttribute("disabled")).toBe(true);
    expect(s3Button?.getAttribute("data-locked")).toBe("true");
    expect(doc.querySelector('[data-oss-plan-badge="ultra"]')?.textContent).toBe(enUS.objectStorage.externalPlanBadge);

    const notice = doc.querySelector('[data-oss-restricted-notice="true"]');
    expect(notice?.textContent).toContain(enUS.objectStorage.externalPlanRestricted);
    const upgradeLink = notice?.querySelector("a");
    expect(upgradeLink?.getAttribute("href")).toBe("/_cloud/billing");
    expect(upgradeLink?.textContent).toContain(enUS.objectStorage.externalUpgradeCta);

    // No S3 credentials inputs and no pointless Save button while already on builtin
    expect(doc.querySelector('input[placeholder="https://s3.example.com"]')).toBeNull();
    expect(doc.querySelector('button[type="submit"]')).toBeNull();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("locks third-party OSS on self-hosted instances when policy disables it", async () => {
  const doc = await renderCard({ allowExternalObjectStorage: false, cloud: null });
  const s3Button = doc.querySelector('button[data-provider="s3"]');
  expect(s3Button?.hasAttribute("disabled")).toBe(true);
  expect(doc.querySelector('[data-oss-plan-badge="ultra"]')).toBeNull();

  const notice = doc.querySelector('[data-oss-restricted-notice="true"]');
  expect(notice?.textContent).toContain(enUS.objectStorage.externalDisabled);
  expect(notice?.querySelector("a")).toBeNull();
});

test("keeps third-party OSS unlocked when allowExternalObjectStorage is true", async () => {
  const doc = await renderCard({ allowExternalObjectStorage: true, cloud: { name: "EdgeEver", planCode: "ultra", isTrial: false } });
  const s3Button = doc.querySelector('button[data-provider="s3"]');
  expect(s3Button?.hasAttribute("disabled")).toBe(false);
  expect(doc.querySelector('[data-oss-restricted-notice="true"]')).toBeNull();
  expect(doc.querySelector('button[type="submit"]')).not.toBeNull();
});
