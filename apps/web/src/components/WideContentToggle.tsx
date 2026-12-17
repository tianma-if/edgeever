import { ChevronsLeftRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { cn } from "@/lib/utils";

export const WideContentToggle = ({
  wideContent,
  onToggle,
  className,
}: {
  wideContent: boolean;
  onToggle: () => void;
  className?: string;
}) => {
  const { t } = useTranslation();
  const label = t("sharing.wideContent");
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
