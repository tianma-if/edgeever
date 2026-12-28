import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";
import { AccountInfoCard } from "./AccountInfoCard";
import { LoginDevicesCard } from "./LoginDevicesCard";

test("web and desktop show the current instance with switching instructions", async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const previousWindow = globalThis.window;
  try {
    for (const desktopClient of [false, true]) {
      globalThis.window = {
        location: { origin: "http://127.0.0.1:5173" },
        edgeeverDesktop: { isAvailable: desktopClient, apiBaseUrl: "https://desktop.example.com" },
        localStorage: { getItem: () => null },
      };
      const html = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
        createElement(AccountInfoCard, {
          user: { id: "user-1", username: "alice", displayName: null, role: "owner" },
          isLoggingOut: false,
          onLogout() {},
        }),
      ));
      const text = parseHTML(html).document.querySelector("div").textContent;
      expect(text).toContain(enUS.session.currentInstance);
      expect(text).toContain(desktopClient ? "https://desktop.example.com" : "http://127.0.0.1:5173");
      if (desktopClient) {
        expect(text).toContain(enUS.session.signOutDescription);
        expect(text).not.toContain(enUS.session.webSignOutDescription);
      } else {
        expect(text).not.toContain(enUS.session.webSignOutDescription);
        expect(text).not.toContain(enUS.session.signOutDescription);
      }
    }
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("account sign-out stays available while the remote device list loads or fails", async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const previousWindow = globalThis.window;
  try {
    globalThis.window = {
      location: { origin: "http://127.0.0.1:5173" },
      edgeeverDesktop: { isAvailable: false },
      localStorage: { getItem: () => null },
    };
    const user = { id: "user-1", username: "alice", displayName: null, role: "owner" };
    for (const state of ["loading", "error"]) {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
      if (state === "error") {
        await queryClient.fetchQuery({
          queryKey: ["auth", "sessions"],
          queryFn: () => { throw new TypeError("Old instance is offline"); },
        }).catch(() => {});
      }
      const render = (isLoggingOut) => renderToStaticMarkup(
        createElement(I18nextProvider, { i18n },
          createElement(QueryClientProvider, { client: queryClient },
            createElement(AccountInfoCard, { user, isLoggingOut, onLogout() {} }),
            createElement(LoginDevicesCard, { authRequired: true }),
          ),
        ),
      );
      const html = render(false);
      expect(html).toContain(state === "error" ? enUS.loginDevices.loadFailed : enUS.loginDevices.loading);
      const button = parseHTML(html).document.querySelector("button");
      expect(button.textContent).toBe(enUS.session.logout);
      expect(button.hasAttribute("disabled")).toBe(false);
      const pendingButton = parseHTML(render(true)).document.querySelector("button");
      expect(pendingButton.textContent).toBe(enUS.session.loggingOut);
      expect(pendingButton.hasAttribute("disabled")).toBe(true);
      queryClient.clear();
    }
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("managed cloud sessions show EdgeEver Cloud tier badges, billing link, and hide billing on mobile shells", async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const previousWindow = globalThis.window;
  try {
    const trialCloud = {
      name: "EdgeEver Cloud",
      planCode: "pro",
      isTrial: true,
      billingUrl: "https://app.edgeever.app/_cloud/billing",
    };

    // Trial user on same-origin web sees Trial badge + "Choose plan" CTA opening /_cloud/billing directly
    globalThis.window = {
      location: { origin: "https://app.edgeever.app" },
      edgeeverDesktop: { isAvailable: false },
      localStorage: { getItem: () => null },
    };
    const trialHtml = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(AccountInfoCard, {
        user: { id: "user-1", username: "alice", displayName: "Alice", role: "owner" },
        cloud: trialCloud,
        isLoggingOut: false,
        onLogout() {},
      }),
    ));
    const trialDoc = parseHTML(trialHtml).document;
    const trialText = trialDoc.querySelector("div")?.textContent ?? "";
    expect(trialDoc.querySelector('[data-cloud-edition-badge="true"]')?.textContent).toContain("EdgeEver Cloud");
    expect(trialDoc.querySelector('[data-cloud-tier-badge="true"]')?.getAttribute("data-cloud-tier")).toBe("trial");
    expect(trialText).not.toContain(enUS.accountInfo.cloudService);
    expect(trialText).toContain(enUS.accountInfo.cloudTrial);
    expect(trialText).not.toContain(enUS.session.currentInstance);
    expect(trialText).not.toContain(enUS.users.roles.owner);
    expect(trialText).not.toContain(enUS.session.webSignOutDescription);
    const trialLink = trialDoc.querySelector("a");
    expect(trialLink?.getAttribute("href")).toBe("/_cloud/billing");
    expect(trialLink?.getAttribute("target")).toBeNull();
    expect(trialLink?.textContent).toContain(enUS.accountInfo.cloudUpgrade);
    expect(trialLink?.getAttribute("class")).toContain("bg-primary");
    expect(trialDoc.querySelector('[data-cloud-promo-badge="true"]')).toBeNull();

    // Active public promotion is highlighted in charcoal alongside the billing CTA
    const promoHtml = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(AccountInfoCard, {
        user: { id: "user-1", username: "alice", displayName: "Alice", role: "owner" },
        cloud: {
          ...trialCloud,
          promo: {
            campaign: "new_year_early_bird",
            discountPercent: 25,
            endsAt: "2099-01-15T15:59:59.000Z",
          },
        },
        isLoggingOut: false,
        onLogout() {},
      }),
    ));
    const promoDoc = parseHTML(promoHtml).document;
    const promoBadge = promoDoc.querySelector('[data-cloud-promo-badge="true"]');
    expect(promoBadge?.textContent).toContain("New Year Early-Bird");
    expect(promoBadge?.textContent).toContain("25% off");
    expect(promoBadge?.getAttribute("class")).toContain("bg-[#2a3037]");
    expect(promoBadge?.getAttribute("class")).not.toContain("emerald");
    expect(promoBadge?.getAttribute("class")).not.toContain("green");

    // Expired public promotion is omitted automatically
    const expiredPromoHtml = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(AccountInfoCard, {
        user: { id: "user-1", username: "alice", displayName: "Alice", role: "owner" },
        cloud: {
          ...trialCloud,
          promo: {
            campaign: "new_year_early_bird",
            discountPercent: 25,
            endsAt: "2020-01-01T00:00:00.000Z",
          },
        },
        isLoggingOut: false,
        onLogout() {},
      }),
    ));
    expect(parseHTML(expiredPromoHtml).document.querySelector('[data-cloud-promo-badge="true"]')).toBeNull();

    // Paid Ultra user on Desktop sees Ultra flagship badge + "Plan & billing" CTA in external browser
    globalThis.window = {
      location: { origin: "http://127.0.0.1:5173" },
      edgeeverDesktop: { isAvailable: true, apiBaseUrl: "https://app.edgeever.app" },
      localStorage: { getItem: () => null },
    };
    const ultraHtml = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(AccountInfoCard, {
        user: { id: "user-1", username: "alice", displayName: "Alice", role: "owner" },
        cloud: {
          name: "EdgeEver Cloud",
          planCode: "ultra",
          isTrial: false,
          billingUrl: "https://app.edgeever.app/_cloud/billing",
        },
        isLoggingOut: false,
        onLogout() {},
      }),
    ));
    const ultraDoc = parseHTML(ultraHtml).document;
    const ultraBadge = ultraDoc.querySelector('[data-cloud-tier-badge="true"]');
    expect(ultraBadge?.getAttribute("data-cloud-tier")).toBe("ultra");
    expect(ultraBadge?.textContent).toBe("Ultra");
    expect(ultraBadge?.getAttribute("class")).toContain("bg-[#2a3037]");
    const desktopLink = ultraDoc.querySelector("a");
    expect(desktopLink?.getAttribute("href")).toBe("https://app.edgeever.app/_cloud/billing");
    expect(desktopLink?.getAttribute("target")).toBe("_blank");
    expect(desktopLink?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(desktopLink?.textContent).toContain(enUS.accountInfo.cloudBilling);

    // Mobile app shells suppress external billing links (App Store compliance)
    globalThis.window = {
      location: { origin: "https://app.edgeever.app" },
      Capacitor: {},
      edgeeverDesktop: { isAvailable: false },
      localStorage: { getItem: () => null },
    };
    const mobileHtml = renderToStaticMarkup(createElement(I18nextProvider, { i18n },
      createElement(AccountInfoCard, {
        user: { id: "user-1", username: "alice", displayName: "Alice", role: "owner" },
        cloud: {
          name: "EdgeEver Cloud",
          planCode: "pro",
          isTrial: false,
          billingUrl: "https://app.edgeever.app/_cloud/billing",
        },
        isLoggingOut: false,
        onLogout() {},
      }),
    ));
    const mobileDoc = parseHTML(mobileHtml).document;
    expect(mobileDoc.querySelector('[data-cloud-tier-badge="true"]')?.getAttribute("data-cloud-tier")).toBe("pro");
    expect(mobileDoc.querySelector("a")).toBeNull();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("renders user avatar image when avatarUrl is valid and ignores unsafe schemes", async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const previousWindow = globalThis.window;
  try {
    globalThis.window = {
      location: { origin: "http://127.0.0.1:5173" },
      edgeeverDesktop: { isAvailable: false },
      localStorage: { getItem: () => null },
    };

    const avatarUrl = "https://lh3.googleusercontent.com/a/example-avatar=s96-c";
    const withAvatarHtml = renderToStaticMarkup(
      createElement(I18nextProvider, { i18n },
        createElement(AccountInfoCard, {
          user: {
            id: "user-1",
            username: "alice@gmail.com",
            displayName: "Alice",
            avatarUrl,
            role: "owner",
          },
          isLoggingOut: false,
          onLogout() {},
        }),
      ),
    );
    const withAvatarDoc = parseHTML(withAvatarHtml).document;
    const img = withAvatarDoc.querySelector("img");
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe(avatarUrl);
    expect(img.getAttribute("referrerPolicy") ?? img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img.getAttribute("alt")).toBe("Alice");
    const withAvatarText = withAvatarDoc.querySelector("div")?.textContent ?? "";
    expect(withAvatarText).toContain("alice@gmail.com");
    expect(withAvatarText).not.toContain("@alice@gmail.com");

    const unsafeHtml = renderToStaticMarkup(
      createElement(I18nextProvider, { i18n },
        createElement(AccountInfoCard, {
          user: {
            id: "user-1",
            username: "alice@gmail.com",
            displayName: "Alice",
            avatarUrl: "javascript:alert(1)",
            role: "owner",
          },
          isLoggingOut: false,
          onLogout() {},
        }),
      ),
    );
    const unsafeDoc = parseHTML(unsafeHtml).document;
    expect(unsafeDoc.querySelector("img")).toBeNull();
    expect(unsafeDoc.querySelector('[data-avatar-initials="true"]')?.textContent).toBe("A");

    const appleNumericHtml = renderToStaticMarkup(
      createElement(I18nextProvider, { i18n },
        createElement(AccountInfoCard, {
          user: {
            id: "user-2",
            username: "1245207870@qq.com",
            displayName: "1245207870",
            avatarUrl: null,
            role: "owner",
          },
          isLoggingOut: false,
          onLogout() {},
        }),
      ),
    );
    const appleNumericDoc = parseHTML(appleNumericHtml).document;
    expect(appleNumericDoc.querySelector("img")).toBeNull();
    expect(appleNumericDoc.querySelector('[data-avatar-initials="true"]')?.textContent).toBe("12");

    const symbolsOnlyHtml = renderToStaticMarkup(
      createElement(I18nextProvider, { i18n },
        createElement(AccountInfoCard, {
          user: {
            id: "user-3",
            username: "---",
            displayName: "   ",
            avatarUrl: null,
            role: "owner",
          },
          isLoggingOut: false,
          onLogout() {},
        }),
      ),
    );
    const symbolsOnlyDoc = parseHTML(symbolsOnlyHtml).document;
    expect(symbolsOnlyDoc.querySelector("img")).toBeNull();
    expect(symbolsOnlyDoc.querySelector('[data-avatar-initials="true"]')).toBeNull();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("LoginDevicesCard shows session count and revoke-other-devices button when other sessions exist", async () => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const now = new Date().toISOString();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  queryClient.setQueryData(["auth", "sessions"], {
    sessions: [
      {
        id: "s-current",
        label: "EdgeEver",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0",
        ipAddress: null,
        ipCountry: "US",
        ipRegion: "Arizona",
        isCurrent: true,
        lastSeenAt: now,
        createdAt: now,
      },
      {
        id: "s-other",
        label: "EdgeEver Cloud",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0",
        ipAddress: null,
        ipCountry: "US",
        ipRegion: "Arizona",
        isCurrent: false,
        lastSeenAt: now,
        createdAt: now,
      },
    ],
  });

  const html = renderToStaticMarkup(
    createElement(I18nextProvider, { i18n },
      createElement(QueryClientProvider, { client: queryClient },
        createElement(LoginDevicesCard, { authRequired: true }),
      ),
    ),
  );
  const doc = parseHTML(html).document;
  expect(html).toContain(enUS.loginDevices.revokeOthers);
  expect(doc.querySelector("ul")?.querySelectorAll("li").length).toBe(2);
  expect(doc.querySelector("p[title]")).toBeNull();
  queryClient.clear();
});
