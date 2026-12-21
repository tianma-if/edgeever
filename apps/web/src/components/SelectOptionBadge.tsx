import { TableMatch } from "./TableMatch";
import { X } from "lucide-react";
import { resolveTableSelectOptionColor, type TableSelectColor } from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SELECT_OPTION_THEME } from "@/lib/select-option-theme";

export function SelectOptionBadge({
  value,
  color,
  field,
  className = "",
  onRemove,
  removeLabel,
}: {
  value: string;
  color?: TableSelectColor;
  field?: { options?: readonly string[]; optionColors?: Readonly<Record<string, TableSelectColor>> };
  className?: string;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  const resolved = color ?? (field ? resolveTableSelectOptionColor(field, value) : "gray");
  const tokens = SELECT_OPTION_THEME[resolved];
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium leading-[1.35] ${tokens.badgeClassName} ${className}`}
    >
      <span className={`size-1.5 shrink-0 rounded-full ${tokens.dotClassName}`} aria-hidden="true" />
      <span className="truncate"><TableMatch text={value} /></span>
      {onRemove && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={removeLabel ?? value}
              onClick={(event) => {
                event.stopPropagation();
                onRemove();
              }}
              className="-mr-0.5 inline-flex size-3.5 shrink-0 items-center justify-center rounded-full opacity-65 transition-opacity hover:bg-black/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring dark:hover:bg-white/15"
            >
              <X className="size-2.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{removeLabel ?? value}</TooltipContent>
        </Tooltip>
      )}
    </span>
  );
}
