import { TableMatch } from "./TableMatch";
import {
  CalendarClock,
  CalendarDays,
  Check,
  ExternalLink,
  FileText,
  Loader2,
  Paperclip,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TableField, TableRecord } from "@edgeever/shared";
import { SelectOptionBadge } from "./SelectOptionBadge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatCardFieldValue, isCardCellEmpty } from "@/lib/table-card-fields";
import { resolveSafeTableUrl } from "@/lib/table-url";
import { cn } from "@/lib/utils";

export function RowNoteOpenButton({
  onClick,
  disabled,
  loading,
  className,
}: {
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const label = t("structuredTable.views.openRowNote");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          draggable={false}
          disabled={disabled}
          aria-label={label}
          className={cn("shrink-0 text-muted-foreground hover:text-foreground", className)}
          onMouseDown={(event) => event.stopPropagation()}
          onDragStart={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            onClick();
          }}
        >
          {loading ? (
            <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
          ) : (
            <FileText aria-hidden="true" className="size-3.5" />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function TableRecordCardFields({
  fields,
  record,
  variant = "card",
  className,
}: {
  fields: readonly TableField[];
  record: TableRecord;
  variant?: "card" | "inline";
  className?: string;
}) {
  const { t } = useTranslation();
  const labels = {
    checked: t("structuredTable.views.checked"),
    unchecked: t("structuredTable.views.unchecked"),
    attachmentCount: (count: number) => t("structuredTable.views.attachmentCount", { count }),
  };

  const visibleEntries = fields
    .map((field) => ({ field, value: record.cells[field.id] ?? null }))
    .filter(({ field, value }) => !isCardCellEmpty(field, value));

  if (visibleEntries.length === 0) return null;

  if (variant === "inline") {
    return (
      <div className={cn("flex min-w-0 flex-wrap items-center justify-end gap-x-2.5 gap-y-1 text-xs", className)}>
        {visibleEntries.map(({ field, value }) => {
          const formatted = formatCardFieldValue(field, value, labels);
          if (!formatted) return null;

          if (field.type === "select") {
            return <SelectOptionBadge key={field.id} value={formatted} field={field} className="max-w-40" />;
          }

          if (field.type === "multiSelect" && Array.isArray(value)) {
            const tags = value.filter((item): item is string => typeof item === "string" && Boolean(item));
            if (tags.length === 0) return null;
            return (
              <div key={field.id} className="flex flex-wrap items-center gap-1">
                {tags.slice(0, 4).map((tag) => (
                  <SelectOptionBadge key={tag} value={tag} field={field} className="max-w-36" />
                ))}
                {tags.length > 4 && (
                  <span className="text-[11px] tabular-nums text-muted-foreground">+{tags.length - 4}</span>
                )}
              </div>
            );
          }

          if (field.type === "checkbox") {
            return (
              <span
                key={field.id}
                className="inline-flex max-w-36 items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] text-foreground"
              >
                <Check aria-hidden="true" className="size-3 shrink-0 stroke-[2.2]" />
                <span className="truncate">{field.name}</span>
                <span className="sr-only">{labels.checked}</span>
              </span>
            );
          }

          if (field.type === "date" || field.type === "datetime") {
            const DateIcon = field.type === "datetime" ? CalendarClock : CalendarDays;
            return (
              <span
                key={field.id}
                className="inline-flex max-w-44 items-center gap-1 text-xs tabular-nums text-muted-foreground"
              >
                <DateIcon aria-hidden="true" className="size-3 shrink-0" />
                <span className="truncate"><TableMatch text={formatted} /></span>
              </span>
            );
          }

          if (field.type === "number") {
            return (
              <span
                key={field.id}
                className="inline-flex max-w-36 items-center gap-1 text-xs tabular-nums text-muted-foreground"
              >
                <span className="truncate text-[11px] text-muted-foreground/80">{field.name}</span>
                <span className="truncate font-medium text-foreground/90"><TableMatch text={formatted} /></span>
              </span>
            );
          }

          if (field.type === "url") {
            const safeUrl = resolveSafeTableUrl(formatted);
            if (!safeUrl) {
              return (
                <span key={field.id} className="max-w-40 truncate text-xs text-muted-foreground">
                  {formatted}
                </span>
              );
            }
            const openLabel = t("structuredTable.openUrl", { url: safeUrl });
            return (
              <Tooltip key={field.id}>
                <TooltipTrigger asChild>
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={openLabel}
                    className="inline-flex max-w-44 items-center gap-1 rounded-sm text-xs text-foreground underline decoration-foreground/40 underline-offset-2 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate"><TableMatch text={formatted} /></span>
                    <ExternalLink aria-hidden="true" className="size-3 shrink-0 opacity-70" />
                  </a>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs break-all">{openLabel}</TooltipContent>
              </Tooltip>
            );
          }

          if (field.type === "attachment") {
            return (
              <span
                key={field.id}
                className="inline-flex max-w-36 items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground"
              >
                <Paperclip aria-hidden="true" className="size-3 shrink-0" />
                <span className="truncate"><TableMatch text={formatted} /></span>
              </span>
            );
          }

          return (
            <span key={field.id} className="max-w-44 truncate text-xs text-muted-foreground">
              {formatted}
            </span>
          );
        })}
      </div>
    );
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {visibleEntries.map(({ field, value }) => {
        const formatted = formatCardFieldValue(field, value, labels);
        if (!formatted) return null;

        if (field.type === "select") {
          return (
            <div key={field.id} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <span className="max-w-full truncate text-[11px] text-muted-foreground">{field.name}</span>
              <SelectOptionBadge value={formatted} field={field} />
            </div>
          );
        }

        if (field.type === "multiSelect" && Array.isArray(value)) {
          const tags = value.filter((item): item is string => typeof item === "string" && Boolean(item));
          if (tags.length === 0) return null;
          return (
            <div key={field.id} className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
              <span className="max-w-full truncate text-[11px] text-muted-foreground">{field.name}</span>
              {tags.slice(0, 5).map((tag) => (
                <SelectOptionBadge key={tag} value={tag} field={field} />
              ))}
              {tags.length > 5 && (
                <span className="text-[11px] tabular-nums text-muted-foreground">+{tags.length - 5}</span>
              )}
            </div>
          );
        }

        if (field.type === "checkbox") {
          return (
            <div key={field.id} className="flex min-w-0 items-center gap-1.5 text-xs text-foreground">
              <span
                aria-hidden="true"
                className="inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-muted text-foreground"
              >
                <Check className="size-3 stroke-[2.2]" />
              </span>
              <span className="min-w-0 truncate">{field.name}</span>
              <span className="sr-only">{labels.checked}</span>
            </div>
          );
        }

        if (field.type === "date" || field.type === "datetime") {
          const DateIcon = field.type === "datetime" ? CalendarClock : CalendarDays;
          return (
            <div key={field.id} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
                <DateIcon aria-hidden="true" className="size-3 shrink-0" />
                <span className="truncate">{field.name}</span>
              </span>
              <span className="min-w-0 truncate tabular-nums text-foreground/90"><TableMatch text={formatted} /></span>
            </div>
          );
        }

        if (field.type === "number") {
          return (
            <div key={field.id} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
              <span className="max-w-full truncate text-[11px] text-muted-foreground">{field.name}</span>
              <span className="min-w-0 truncate font-medium tabular-nums text-foreground/90"><TableMatch text={formatted} /></span>
            </div>
          );
        }

        if (field.type === "url") {
          const safeUrl = resolveSafeTableUrl(formatted);
          const openLabel = safeUrl ? t("structuredTable.openUrl", { url: safeUrl }) : null;
          return (
            <div key={field.id} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <span className="max-w-full truncate text-[11px] text-muted-foreground">{field.name}</span>
              {safeUrl && openLabel ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                      aria-label={openLabel}
                      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-sm text-xs text-foreground underline decoration-foreground/40 underline-offset-2 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="truncate"><TableMatch text={formatted} /></span>
                      <ExternalLink aria-hidden="true" className="size-3 shrink-0 opacity-70" />
                    </a>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs break-all">{openLabel}</TooltipContent>
                </Tooltip>
              ) : (
                <span className="min-w-0 truncate text-foreground/90"><TableMatch text={formatted} /></span>
              )}
            </div>
          );
        }

        if (field.type === "attachment") {
          return (
            <div key={field.id} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <span className="max-w-full truncate text-[11px] text-muted-foreground">{field.name}</span>
              <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                <Paperclip aria-hidden="true" className="size-3 shrink-0" />
                <span className="truncate"><TableMatch text={formatted} /></span>
              </span>
            </div>
          );
        }

        return (
          <div key={field.id} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
            <span className="max-w-full truncate text-[11px] text-muted-foreground">{field.name}</span>
            <span className="min-w-0 truncate text-foreground/90"><TableMatch text={formatted} /></span>
          </div>
        );
      })}
    </div>
  );
}
