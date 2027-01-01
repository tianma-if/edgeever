import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { useEffect } from "react";
import { BrowserRouter, HashRouter } from "react-router";
import { App, warmWebWorkspace } from "./app/App";
import { beginAppBootstrap, getOrCreateReactRoot, isCurrentAppBootstrap } from "./lib/react-root";
import { isWorkspaceNavigation } from "./lib/workspace-route";
import { bootstrapI18n } from "./i18n";
import { installChunkLoadRecovery } from "./lib/chunk-load-recovery";
import { withEnvironmentTitlePrefix } from "./lib/environment-title";
import { initializeTheme, ThemeProvider } from "./components/ThemeProvider";
import { installPhoneImageFillStyle } from "@edgeever/shared/image-display";
import { installDesktopClipboardBridge } from "./lib/clipboard";
import { installMacTitleBarSync } from "./lib/mac-titlebar";
import { applyEditorBodyFontPreference, applyEditorMonoFontPreference } from "./lib/editor-body-font";
import { installEditorBodyFontFaces } from "./lib/editor-body-font-faces";
import { applyUiFontPreference } from "./lib/ui-font";
import { DesktopRendererErrorBoundary } from "./components/DesktopRendererErrorBoundary";
import { reportDesktopRendererReadyAfterPaint } from "./lib/desktop-renderer-ready";
import { startWebTelemetry } from "./lib/telemetry";
import "./styles/globals.css";
import "./styles/editor-body-fonts.css";

installPhoneImageFillStyle();
installDesktopClipboardBridge();
installMacTitleBarSync();

const DEVELOPMENT_PWA_RELOAD_KEY = "edgeever.dev-pwa-reset";
const isDesktopRenderer = __EDGEEVER_DESKTOP_BUILD__ || window.edgeeverDesktop?.isAvailable === true;

installChunkLoadRecovery({ desktop: isDesktopRenderer });

const DesktopBootstrapReady = () => {
  useEffect(() => reportDesktopRendererReadyAfterPaint(), []);
  return null;
};

if (import.meta.env.DEV) {
  if (__EDGEEVER_DEVELOPMENT_PROFILE__) {
    document.documentElement.dataset.edgeeverEnvironment = __EDGEEVER_DEVELOPMENT_PROFILE__;
  }
  document.title = withEnvironmentTitlePrefix(document.title, {
    development: true,
    profile: __EDGEEVER_DEVELOPMENT_PROFILE__,
  });
}

const clearLegacyServiceWorkers = async (options: { reloadIfControlled: boolean }) => {
  if (!("serviceWorker" in navigator)) {
    return false;
  }

  const hadController = Boolean(navigator.serviceWorker.controller);

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      registrations.map(async (registration) => {
        try {
          if (registration.navigationPreload) {
            await registration.navigationPreload.disable();
          }
        } catch {
          // Ignore unsupported or already-disabled navigation preload.
        }
        await registration.unregister();
      }),
    );

    if ("caches" in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(cacheNames.map((cacheName) => window.caches.delete(cacheName)));
    }
  } catch (error) {
    console.warn("Failed to clear legacy service worker state", error);
  }

  if (options.reloadIfControlled) {
    // A still-controlling worker can keep serving a broken HMR shell after a
    // runtime crash. Force one clean reload once the worker is unregistered.
    if (hadController && window.sessionStorage.getItem(DEVELOPMENT_PWA_RELOAD_KEY) !== "1") {
      window.sessionStorage.setItem(DEVELOPMENT_PWA_RELOAD_KEY, "1");
      window.location.reload();
      return true;
    }

    window.sessionStorage.removeItem(DEVELOPMENT_PWA_RELOAD_KEY);
  }

  return false;
};

const mountApp = (queryClient: QueryClient) => {
  const root = document.getElementById("root");

  if (!root) {
    throw new Error("Root element not found");
  }

  initializeTheme();
  installDesktopClipboardBridge();
  installEditorBodyFontFaces();
  applyEditorBodyFontPreference();
  applyEditorMonoFontPreference();
  applyUiFontPreference();
  const Router = isDesktopRenderer ? HashRouter : BrowserRouter;

  getOrCreateReactRoot(root, {
    onUncaughtError(error, errorInfo) {
      console.error("Uncaught React error", error, errorInfo.componentStack);
    },
  }).render(
    <React.StrictMode>
      <DesktopRendererErrorBoundary>
        <DesktopBootstrapReady />
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <Router>
              <App />
            </Router>
          </ThemeProvider>
        </QueryClientProvider>
      </DesktopRendererErrorBoundary>
    </React.StrictMode>
  );
};

const bootstrap = async () => {
  initializeTheme();
  const generation = beginAppBootstrap();
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: 1,
        staleTime: 15_000,
      },
    },
  });

  if (import.meta.env.PROD && !isDesktopRenderer && isWorkspaceNavigation({ request: { mode: "navigate" }, url: new URL(location.href), sameOrigin: true })) {
    warmWebWorkspace(queryClient);
  }
  await bootstrapI18n();
  if (!isCurrentAppBootstrap(generation)) {
    return;
  }
  if (import.meta.env.DEV) {
    const reloading = await clearLegacyServiceWorkers({ reloadIfControlled: true });
    if (reloading || !isCurrentAppBootstrap(generation)) {
      return;
    }
  } else if (!isDesktopRenderer) {
    void clearLegacyServiceWorkers({ reloadIfControlled: false });
    startWebTelemetry();
  }

  mountApp(queryClient);
};

void bootstrap();
