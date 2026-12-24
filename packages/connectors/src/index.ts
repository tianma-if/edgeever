export * from "./contract";
export { ConnectorRegistry } from "./registry";
export { htmlToCleanMarkdown, decodeHtmlEntities } from "./html-to-markdown";

import type { ConnectorManifest, ConnectorProvider } from "./contract";
import { ConnectorRegistry } from "./registry";

export interface CreateConnectorRegistryOptions {
  providers?: Iterable<ConnectorProvider>;
  manifests?: Iterable<ConnectorManifest>;
}

/**
 * Pure Web/Edge-safe registry shared by all server runtimes (Cloudflare Workers and
 * self-hosted Docker), Web UI, and API validation.
 * Ships empty in the open-source core; commercial packs or custom host runtimes
 * register providers/manifests explicitly via options or ConnectorRegistry methods.
 */
export const createUniversalConnectorRegistry = (
  options: CreateConnectorRegistryOptions = {},
): ConnectorRegistry => {
  const registry = new ConnectorRegistry();
  for (const manifest of options.manifests ?? []) {
    registry.registerManifest(manifest);
  }
  for (const provider of options.providers ?? []) {
    registry.registerProvider(provider);
  }
  return registry;
};
