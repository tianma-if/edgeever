import { ChevronsLeftRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { cn } from "@/lib/utils";

export const WideContentToggle = ({
  wideContent,
  onToggle,
  className,
  variant = "icon",
}: {
  wideContent: boolean;
  onToggle: () => void;
  className?: string;
  variant?: "icon" | "segment";
}) => {
  const { t } = useTranslation();
  const label = t("sharing.wideContent");
  if (variant === "segment") {
    return (
      <ButtonTooltip title={label}>
        <button
          type="button"
          className={cn(
            wideContent ? "bg-card text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900",
            className,
          )}
          aria-label={label}
          aria-pressed={wideContent}
          onClick={onToggle}
        >
          <ChevronsLeftRight className="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </button>
      </ButtonTooltip>
    );
  }
  return (
    <ButtonTooltip title={label}>
      <Button
        type="button"
        variant={wideContent ? "solid" : "ghost"}
        size="icon"
        className={cn("shrink-0", className)}
        aria-label={label}
        aria-pressed={wideContent}
        onClick={onToggle}
      >
        <ChevronsLeftRight className="size-4" aria-hidden="true" />
      </Button>
    </ButtonTooltip>
  );
};
