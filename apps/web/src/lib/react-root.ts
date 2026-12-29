import { createRoot, type Root, type RootOptions } from "react-dom/client";

const ROOT_REGISTRY_KEY = Symbol.for("edgeever.reactRootRegistry");
const BOOTSTRAP_GENERATION_KEY = Symbol.for("edgeever.bootstrapGeneration");

type RootRegistryHost = typeof globalThis & {
  [ROOT_REGISTRY_KEY]?: WeakMap<Element, Root>;
  [BOOTSTRAP_GENERATION_KEY]?: number;
};

const getRootRegistry = (): WeakMap<Element, Root> => {
  const host = globalThis as RootRegistryHost;
  if (!host[ROOT_REGISTRY_KEY]) {
    host[ROOT_REGISTRY_KEY] = new WeakMap<Element, Root>();
  }
  return host[ROOT_REGISTRY_KEY];
};

export const getOrCreateReactRoot = (
  container: Element,
  options?: RootOptions,
  createRootFn: typeof createRoot = createRoot,
): Root => {
  const registry = getRootRegistry();
  const existing = registry.get(container);
  if (existing) {
    return existing;
  }
  const next = createRootFn(container, options);
  registry.set(container, next);
  return next;
};

export const beginAppBootstrap = (): number => {
  const host = globalThis as RootRegistryHost;
  const next = (host[BOOTSTRAP_GENERATION_KEY] ?? 0) + 1;
  host[BOOTSTRAP_GENERATION_KEY] = next;
  return next;
};

export const isCurrentAppBootstrap = (generation: number): boolean => {
  const host = globalThis as RootRegistryHost;
  return host[BOOTSTRAP_GENERATION_KEY] === generation;
};
