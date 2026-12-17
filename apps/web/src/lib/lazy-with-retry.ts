import React, { lazy, type ComponentType, type LazyExoticComponent } from "react";

const CHUNK_LOAD_ERROR_PATTERNS = [
  "failed to fetch dynamically imported module",
  "importing a module script failed",
  "error loading dynamically imported module",
  "loading chunk",
  "loading css chunk",
  "unable to preload css",
];

/**
 * Identify transient dynamic import / asset chunk failures caused by network
 * interruptions or stale hashed bundles after a deployment.
 */
export const isChunkLoadError = (error: unknown): boolean => {
  if (!error) return false;
  const name = error instanceof Error ? error.name : "";
  if (name === "ChunkLoadError") return true;
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return CHUNK_LOAD_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
};

export const formatErrorSummary = (error: Error, maxLength = 240): string => {
  const name = error.name?.trim() || "Error";
  const message = error.message?.trim();
  const combined = message ? `${name}: ${message}` : name;
  return combined.length > maxLength ? `${combined.slice(0, maxLength - 1)}…` : combined;
};

export const buildErrorDetailsText = (
  error: Error,
  options?: { componentStack?: string; href?: string },
): string => {
  const lines = [
    `Name: ${error.name || "Error"}`,
    `Message: ${error.message || "(empty)"}`,
  ];
  const href = options?.href ?? (typeof window !== "undefined" ? window.location?.href : undefined);
  if (href) lines.push(`URL: ${href}`);
  if (error.stack) lines.push("", "Stack:", error.stack.trim());
  if (options?.componentStack?.trim()) {
    lines.push("", "Component Stack:", options.componentStack.trim());
  }
  return lines.join("\n");
};

type LazyModule<T extends ComponentType<any>> = { default: T };

/**
 * Create a module loader controller for `React.lazy` that retries chunk-load
 * failures once automatically and clears its failed state so subsequent retries
 * or route switches genuinely re-fetch instead of re-throwing a cached rejection.
 */
export const createRetryableLazyLoader = <T extends ComponentType<any>>(
  loader: () => Promise<LazyModule<T>>,
  onResetLazy: () => void,
  retryOnce = true,
) => {
  let cachedModule: LazyModule<T> | null = null;
  let inFlight: Promise<LazyModule<T>> | null = null;

  const attemptLoad = async (remainingRetries: number): Promise<LazyModule<T>> => {
    try {
      const loaded = await loader();
      cachedModule = loaded;
      return loaded;
    } catch (error) {
      if (remainingRetries > 0 && isChunkLoadError(error)) {
        return attemptLoad(remainingRetries - 1);
      }
      throw error;
    }
  };

  return {
    getCached: () => cachedModule,
    load: () => {
      if (cachedModule) return Promise.resolve(cachedModule);
      if (!inFlight) {
        inFlight = attemptLoad(retryOnce ? 1 : 0).then(
          (loaded) => {
            inFlight = null;
            return loaded;
          },
          (error) => {
            inFlight = null;
            onResetLazy();
            throw error;
          },
        );
      }
      return inFlight;
    },
  };
};

/**
 * Drop-in replacement for `React.lazy` that recovers cleanly on retry or view
 * switches after a failed dynamic import.
 */
export const lazyWithRetry = <T extends ComponentType<any>>(
  loader: () => Promise<LazyModule<T>>,
): ComponentType<React.ComponentProps<T>> & { preload: () => Promise<LazyModule<T>> } => {
  let currentLazy: LazyExoticComponent<T> | null = null;
  const controller = createRetryableLazyLoader(loader, () => {
    currentLazy = null;
  });

  const LazyRetryWrapper = (props: React.ComponentProps<T>) => {
    const cached = controller.getCached();
    if (cached) {
      const Resolved = cached.default;
      return React.createElement(Resolved, props);
    }
    if (!currentLazy) {
      currentLazy = lazy(controller.load);
    }
    return React.createElement(currentLazy, props);
  };

  return Object.assign(LazyRetryWrapper, { preload: controller.load });
};
