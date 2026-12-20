export type ExtensionPlatform = "web" | "desktop" | "android" | "ios";

export interface LocalizedExtensionMetadata {
  name?: string;
  description?: string;
}

export type ExtensionLocales = Record<string, LocalizedExtensionMetadata>;

export const ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)+$/;
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const normalizeExtensionLocales = (value: unknown, label: string): ExtensionLocales | undefined => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error(`${label} locales must be an object.`);
  const entries = Object.entries(value);
  if (entries.length > 50) throw new Error(`${label} cannot declare more than 50 locales.`);
  const normalizedKeys = new Set<string>();
  const locales: ExtensionLocales = {};
  for (const [rawLocale, metadata] of entries) {
    let locale: string;
    try {
      locale = Intl.getCanonicalLocales(rawLocale.trim().replaceAll("_", "-"))[0] ?? "";
    } catch {
      locale = "";
    }
    if (!locale) throw new Error(`${label} locale ${rawLocale} must be a BCP 47 language tag.`);
    const normalizedKey = locale.toLocaleLowerCase();
    if (normalizedKeys.has(normalizedKey)) throw new Error(`${label} contains a duplicate locale: ${locale}.`);
    normalizedKeys.add(normalizedKey);
    if (!isRecord(metadata)) throw new Error(`${label} locale ${locale} must be an object.`);
    if (metadata.name !== undefined && (typeof metadata.name !== "string" || !metadata.name.trim() || metadata.name.length > 200)) {
      throw new Error(`${label} locale ${locale} name must be between 1 and 200 characters.`);
    }
    if (metadata.description !== undefined && (typeof metadata.description !== "string" || !metadata.description.trim() || metadata.description.length > 2000)) {
      throw new Error(`${label} locale ${locale} description must be between 1 and 2000 characters.`);
    }
    if (metadata.name === undefined && metadata.description === undefined) {
      throw new Error(`${label} locale ${locale} must declare a name or description.`);
    }
    locales[locale] = {
      ...(typeof metadata.name === "string" ? { name: metadata.name.trim() } : {}),
      ...(typeof metadata.description === "string" ? { description: metadata.description.trim() } : {}),
    };
  }
  return locales;
};
