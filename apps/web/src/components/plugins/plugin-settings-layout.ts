import type { PluginSettingField, PluginSettingGroup } from "@edgeever/plugin-api";

export interface PluginSettingFieldGroup {
  id: string;
  compact: boolean;
  group?: PluginSettingGroup;
  fields: PluginSettingField[];
}

const fieldNamespace = (field: PluginSettingField) => {
  const dotIndex = field.key.indexOf(".");
  return dotIndex === -1 ? "" : field.key.slice(0, dotIndex);
};

const resolveDeclaredGroupId = (
  field: PluginSettingField,
  declaredById: ReadonlyMap<string, PluginSettingGroup>,
): string | null => {
  if (field.group && declaredById.has(field.group)) return field.group;
  const namespace = fieldNamespace(field);
  return namespace && declaredById.has(namespace) ? namespace : null;
};

export const groupPluginSettingFields = (
  fields: PluginSettingField[],
  declaredGroups: readonly PluginSettingGroup[] = [],
): PluginSettingFieldGroup[] => {
  const declaredById = new Map(declaredGroups.map((group) => [group.id, group]));
  const groups: PluginSettingFieldGroup[] = [];
  for (let index = 0; index < fields.length;) {
    const field = fields[index]!;
    const declaredGroupId = resolveDeclaredGroupId(field, declaredById);
    if (declaredGroupId) {
      let end = index + 1;
      while (end < fields.length && resolveDeclaredGroupId(fields[end]!, declaredById) === declaredGroupId) end += 1;
      groups.push({
        id: `group:${declaredGroupId}:${field.key}`,
        compact: false,
        group: declaredById.get(declaredGroupId)!,
        fields: fields.slice(index, end),
      });
      index = end;
      continue;
    }

    const namespace = fieldNamespace(field);
    let end = index + 1;
    while (
      end < fields.length
      && resolveDeclaredGroupId(fields[end]!, declaredById) === null
      && fieldNamespace(fields[end]!) === namespace
    ) {
      end += 1;
    }
    const run = fields.slice(index, end);
    groups.push({
      id: `${namespace || "default"}:${field.key}`,
      compact: Boolean(namespace) && run.length >= 3 && run.every((item) => item.type === "boolean"),
      fields: run,
    });
    index = end;
  }
  return groups;
};
