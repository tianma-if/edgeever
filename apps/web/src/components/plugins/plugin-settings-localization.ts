import type { PluginSettingField, PluginSettingGroup } from "@edgeever/plugin-api";

const pickLocalizedCopy = <T>(locales: Record<string, T> | undefined, locale: string | undefined): T | undefined => {
  if (!locale || !locales) return undefined;
  const normalized = locale.trim().replaceAll("_", "-").toLocaleLowerCase();
  const entries = Object.entries(locales);
  const exact = entries.find(([candidate]) => candidate.toLocaleLowerCase() === normalized)?.[1];
  if (exact) return exact;
  const language = normalized.split("-")[0];
  return entries.find(([candidate]) => candidate.toLocaleLowerCase().split("-")[0] === language)?.[1];
};

export const localizePluginSettingGroup = (group: PluginSettingGroup, locale: string | undefined): PluginSettingGroup => {
  const copy = pickLocalizedCopy(group.locales, locale);
  if (!copy) return group;
  return {
    ...group,
    label: copy.label ?? group.label,
    description: copy.description ?? group.description,
  };
};

export const localizePluginSettingField = (field: PluginSettingField, locale: string | undefined): PluginSettingField => {
  const copy = pickLocalizedCopy(field.locales, locale);
  if (!copy) return field;
  return {
    ...field,
    label: copy.label ?? field.label,
    description: copy.description ?? field.description,
    ...((field.type === "text" || field.type === "secret") && copy.placeholder ? { placeholder: copy.placeholder } : {}),
    ...(field.type === "select" && copy.options ? {
      options: field.options.map((option) => ({ ...option, label: copy.options?.[option.value] ?? option.label })),
    } : {}),
  } as PluginSettingField;
};
