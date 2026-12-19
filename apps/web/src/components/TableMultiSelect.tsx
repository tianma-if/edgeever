import type { TableField } from "@edgeever/shared";
import { TableOptionPicker, type TableOptionPickerChevron } from "./TableOptionPicker";

export function TableMultiSelect({
  field,
  values,
  disabled,
  placeholder,
  ariaLabel,
  className,
  chevron = "none",
  onChange,
  onCreateOption,
  onOpenChange,
}: {
  field: Pick<TableField, "name" | "options" | "optionColors">;
  values: readonly string[];
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  chevron?: TableOptionPickerChevron;
  onChange: (next: string[]) => void;
  onCreateOption?: (option: string) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <TableOptionPicker
      mode="multiple"
      field={field}
      selectedValues={values}
      disabled={disabled}
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      className={className}
      chevron={chevron}
      onChange={onChange}
      onCreateOption={onCreateOption}
      onOpenChange={onOpenChange}
    />
  );
}
