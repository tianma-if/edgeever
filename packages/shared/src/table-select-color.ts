export const TABLE_SELECT_COLORS = [
  "blue",
  "rose",
  "purple",
  "amber",
  "orange",
  "green",
  "teal",
  "pink",
  "gray",
] as const;

export type TableSelectColor = (typeof TABLE_SELECT_COLORS)[number];

const SELECT_COLOR_SET = new Set<string>(TABLE_SELECT_COLORS);

export const isTableSelectColor = (value: unknown): value is TableSelectColor =>
  typeof value === "string" && SELECT_COLOR_SET.has(value);

export const cleanTableSelectOptionColors = (
  value: unknown,
  options: readonly string[],
): Record<string, TableSelectColor> | undefined => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const optionSet = new Set(options);
  const cleaned: Record<string, TableSelectColor> = {};
  for (const [option, color] of Object.entries(value as Record<string, unknown>)) {
    if (!optionSet.has(option) || !isTableSelectColor(color)) continue;
    cleaned[option] = color;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
};

const hashSelectOptionIndex = (option: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < option.length; i += 1) {
    hash ^= option.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % TABLE_SELECT_COLORS.length;
};

export const hashSelectOptionColor = (option: string): TableSelectColor =>
  TABLE_SELECT_COLORS[hashSelectOptionIndex(option)]!;

export const resolveTableSelectOptionColors = (
  options: readonly string[],
  optionColors?: Readonly<Record<string, TableSelectColor>>,
): Map<string, TableSelectColor> => {
  const resolved = new Map<string, TableSelectColor>();
  const used = new Set<TableSelectColor>();

  for (const option of options) {
    const explicit = optionColors?.[option];
    if (isTableSelectColor(explicit)) {
      resolved.set(option, explicit);
      used.add(explicit);
    }
  }

  for (const option of options) {
    if (resolved.has(option)) continue;
    const start = hashSelectOptionIndex(option);
    let chosen = TABLE_SELECT_COLORS[start]!;
    if (used.size < TABLE_SELECT_COLORS.length) {
      for (let offset = 0; offset < TABLE_SELECT_COLORS.length; offset += 1) {
        const candidate = TABLE_SELECT_COLORS[(start + offset) % TABLE_SELECT_COLORS.length]!;
        if (!used.has(candidate)) {
          chosen = candidate;
          break;
        }
      }
    }
    resolved.set(option, chosen);
    used.add(chosen);
  }

  return resolved;
};

export const resolveTableSelectOptionColor = (
  field: { options?: readonly string[]; optionColors?: Readonly<Record<string, TableSelectColor>> },
  value: string,
): TableSelectColor => {
  const options = field.options ?? [];
  if (options.includes(value)) {
    return resolveTableSelectOptionColors(options, field.optionColors).get(value) ?? hashSelectOptionColor(value);
  }
  const explicit = field.optionColors?.[value];
  if (isTableSelectColor(explicit)) return explicit;
  return hashSelectOptionColor(value);
};
