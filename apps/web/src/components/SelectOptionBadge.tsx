import { resolveTableSelectOptionColor, type TableSelectColor } from "@edgeever/shared";
import { TableMatch } from "./TableSearch";
import { SELECT_OPTION_THEME } from "@/lib/select-option-theme";

export function SelectOptionBadge({
  value,
  color,
  field,
  className = "",
}: {
  value: string;
  color?: TableSelectColor;
  field?: { options?: readonly string[]; optionColors?: Readonly<Record<string, TableSelectColor>> };
  className?: string;
}) {
  const resolved = color ?? (field ? resolveTableSelectOptionColor(field, value) : "gray");
  const tokens = SELECT_OPTION_THEME[resolved];
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-[5px] px-2 py-0.5 text-xs font-medium leading-[1.35] ${tokens.badgeClassName} ${className}`}
    >
      <span className="truncate"><TableMatch text={value} /></span>
    </span>
  );
}
