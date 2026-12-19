import {
  FIELD_NAME_LIMIT,
  TABLE_OPTION_LIMIT,
  type TableField,
} from "@edgeever/shared";

export type TableOptionFieldLike = Pick<TableField, "name" | "options" | "optionColors">;

export const normalizeOptionPickerQuery = (raw: string): string =>
  raw.replace(/\s+/g, " ").trim();

export const buildPickerOptions = (
  fieldOptions: readonly string[] | undefined,
  selectedValues: readonly string[],
  extraOptions?: readonly string[],
): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  const push = (candidate: string | undefined) => {
    if (!candidate || seen.has(candidate)) return;
    seen.add(candidate);
    result.push(candidate);
  };
  for (const option of fieldOptions ?? []) push(option);
  for (const option of extraOptions ?? []) push(option);
  for (const option of selectedValues) push(option);
  return result;
};

export const filterPickerOptions = (
  options: readonly string[],
  query: string,
): string[] => {
  const trimmed = normalizeOptionPickerQuery(query);
  if (!trimmed) return [...options];
  const needle = trimmed.toLocaleLowerCase();
  return options.filter((option) => option.toLocaleLowerCase().includes(needle));
};

export const canCreatePickerOption = ({
  query,
  allOptions,
  fieldOptionCount,
  enabled,
  disabled,
}: {
  query: string;
  allOptions: readonly string[];
  fieldOptionCount: number;
  enabled: boolean;
  disabled?: boolean;
}): boolean => {
  if (!enabled || disabled) return false;
  const trimmed = normalizeOptionPickerQuery(query);
  if (!trimmed || trimmed.length > FIELD_NAME_LIMIT) return false;
  if (fieldOptionCount >= TABLE_OPTION_LIMIT) return false;
  const needle = trimmed.toLocaleLowerCase();
  return !allOptions.some((option) => option.toLocaleLowerCase() === needle);
};

export const resolvePreviewOptionField = (
  field: Pick<TableField, "options" | "optionColors">,
  candidate: string,
): Pick<TableField, "options" | "optionColors"> => ({
  options: [...(field.options ?? []), candidate],
  optionColors: field.optionColors,
});

export const resolveInitialPickerHighlight = ({
  filtered,
  selectedValues,
  query,
  canCreate,
}: {
  filtered: readonly string[];
  selectedValues: readonly string[];
  query: string;
  canCreate: boolean;
}): number => {
  if (filtered.length === 0) return canCreate ? 0 : -1;
  if (!normalizeOptionPickerQuery(query) && selectedValues.length === 1) {
    const selectedIndex = filtered.indexOf(selectedValues[0]!);
    if (selectedIndex >= 0) return selectedIndex;
  }
  return 0;
};

export const stepPickerHighlight = (
  current: number,
  delta: -1 | 1,
  totalCount: number,
): number => {
  if (totalCount <= 0) return -1;
  if (current < 0 || current >= totalCount) {
    return delta > 0 ? 0 : totalCount - 1;
  }
  return (current + delta + totalCount) % totalCount;
};
