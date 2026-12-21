import type { PluginManifest, PluginSettingValue } from "@edgeever/plugin-api";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import { validateSettingValue } from "@/lib/plugins/plugin-host-helpers";

const publicFields = (manifest: PluginManifest) => (manifest.settings?.fields ?? []).filter(field => field.type !== "secret");

export async function exportSettings(host: EdgeEverPluginHost, manifest: PluginManifest) {
  const entries = await Promise.all(publicFields(manifest).map(async field =>
    [field.key, await host.getSettingValue(manifest.id, field.key)] as const));
  return { plugin: manifest.id, version: manifest.settings?.version ?? 1, values: Object.fromEntries(entries) };
}

export function parseSettings(manifest: PluginManifest, raw: string) {
  const data = JSON.parse(raw);
  const version = manifest.settings?.version ?? 1;
  if (data?.plugin !== manifest.id || !Number.isSafeInteger(data.version) || data.version < 1 || data.version > version
    || !data.values || typeof data.values !== "object" || Array.isArray(data.values)) throw new Error("Invalid settings file");
  const allowed = publicFields(manifest);
  const changes = new Map<string, PluginSettingValue | null>();
  for (const key of Object.keys(data.values)) {
    const field = allowed.find(f => f.key === key || (data.version < version && f.previousKey === key));
    if (!field || changes.has(field.key)) throw new Error("Unknown or private setting");
    const value = data.values[key];
    changes.set(field.key, value === null ? null : validateSettingValue(field, value));
  }
  return changes;
}

export async function applySettings(host: EdgeEverPluginHost, manifest: PluginManifest, raw?: string) {
  const changes = raw === undefined ? new Map(publicFields(manifest).map(f => [f.key, null])) : parseSettings(manifest, raw);
  const previous = new Map<string, PluginSettingValue | null>();
  const write = (key: string, value: PluginSettingValue | null) => value === null
    ? host.removeSettingValue(manifest.id, key) : host.setSettingValue(manifest.id, key, value);
  try {
    for (const [key, value] of changes) {
      const old = await host.hasSettingValue(manifest.id, key) ? await host.getSettingValue(manifest.id, key) : null;
      await write(key, value);
      previous.set(key, old);
    }
  } catch (error) {
    await Promise.allSettled([...previous].map(([key, value]) => write(key, value)));
    throw error;
  }
}
