import { ConnectorError, type ConnectorProvider } from "../contract";

/**
 * Standard contract assertions for any official or community ConnectorProvider.
 */
export const assertConnectorProviderContract = (provider: ConnectorProvider): void => {
  const { manifest } = provider;
  if (!/^[a-z0-9][a-z0-9-_]{1,63}$/.test(manifest.id)) {
    throw new ConnectorError("invalid_manifest", `Provider id "${manifest.id}" must be lowercase kebab/snake case.`);
  }
  if (!manifest.name.trim() || !manifest.nameZh.trim()) {
    throw new ConnectorError("invalid_manifest", `Provider "${manifest.id}" must declare both name and nameZh.`);
  }
  if (manifest.runtimes.length === 0) {
    throw new ConnectorError("invalid_manifest", `Provider "${manifest.id}" must declare at least one runtime.`);
  }
  if (manifest.capabilities.length === 0) {
    throw new ConnectorError("invalid_manifest", `Provider "${manifest.id}" must declare at least one capability.`);
  }
  if (typeof provider.testConnection !== "function") {
    throw new ConnectorError("invalid_provider", `Provider "${manifest.id}" must implement testConnection().`);
  }
  if (manifest.capabilities.includes("browse") && typeof provider.browse !== "function") {
    throw new ConnectorError("invalid_provider", `Provider "${manifest.id}" declares browse but lacks browse().`);
  }
  if (manifest.capabilities.includes("pull") && typeof provider.pull !== "function") {
    throw new ConnectorError("invalid_provider", `Provider "${manifest.id}" declares pull but lacks pull().`);
  }
  if (manifest.capabilities.includes("push") && typeof provider.push !== "function") {
    throw new ConnectorError("invalid_provider", `Provider "${manifest.id}" declares push but lacks push().`);
  }
  const seenKeys = new Set<string>();
  for (const field of manifest.credentialFields) {
    if (!field.key.trim() || seenKeys.has(field.key)) {
      throw new ConnectorError("invalid_manifest", `Duplicate or empty credential field "${field.key}" in "${manifest.id}".`);
    }
    seenKeys.add(field.key);
  }
};
