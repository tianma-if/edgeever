import {
  ConnectorError,
  type ConnectorCapability,
  type ConnectorManifest,
  type ConnectorProvider,
  type ConnectorRuntime,
} from "./contract";

export class ConnectorRegistry {
  private readonly manifests = new Map<string, ConnectorManifest>();
  private readonly providers = new Map<string, ConnectorProvider>();

  registerManifest(manifest: ConnectorManifest): this {
    if (!manifest.id || !/^[a-z0-9][a-z0-9-_]{1,63}$/.test(manifest.id)) {
      throw new ConnectorError(
        "invalid_provider_id",
        `Invalid connector provider id: "${manifest.id}".`,
        400,
      );
    }
    this.manifests.set(manifest.id, manifest);
    return this;
  }

  registerProvider(provider: ConnectorProvider): this {
    this.registerManifest(provider.manifest);
    this.providers.set(provider.manifest.id, provider);
    return this;
  }

  listManifests(filter?: {
    runtime?: ConnectorRuntime;
    capability?: ConnectorCapability;
  }): ConnectorManifest[] {
    const all = Array.from(this.manifests.values());
    return all.filter((manifest) => {
      if (filter?.runtime && !manifest.runtimes.includes(filter.runtime)) return false;
      if (filter?.capability && !manifest.capabilities.includes(filter.capability)) return false;
      return true;
    });
  }

  getManifest(providerId: string): ConnectorManifest | null {
    return this.manifests.get(providerId) ?? null;
  }

  getProvider(providerId: string): ConnectorProvider | null {
    return this.providers.get(providerId) ?? null;
  }

  requireManifest(providerId: string): ConnectorManifest {
    const manifest = this.getManifest(providerId);
    if (!manifest) {
      throw new ConnectorError("unknown_connector_provider", `Unknown connector provider: "${providerId}".`, 404);
    }
    return manifest;
  }

  requireProvider(providerId: string, currentRuntime?: ConnectorRuntime): ConnectorProvider {
    const manifest = this.requireManifest(providerId);
    const provider = this.getProvider(providerId);
    const unsupportedForRuntime = currentRuntime ? !manifest.runtimes.includes(currentRuntime) : false;
    if (!provider || unsupportedForRuntime) {
      const hint = manifest.runtimes.join(", ");
      throw new ConnectorError(
        "connector_runtime_unsupported",
        `Connector "${manifest.name}" cannot execute in ${currentRuntime ?? "this"} runtime (supported: ${hint}).`,
        400,
        { providerId, supportedRuntimes: manifest.runtimes },
      );
    }
    return provider;
  }
}
