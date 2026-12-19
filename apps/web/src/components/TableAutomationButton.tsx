import { Workflow } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";

export function TableAutomationButton({
  count,
  disabled,
  onClick,
}: {
  count: number;
  disabled: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const hasRules = count > 0;

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={`h-7 gap-1.5 px-2 text-xs ${
        hasRules
          ? "bg-workspace-selection font-medium text-slate-950 hover:bg-workspace-selection/90 hover:text-slate-950"
          : "font-normal text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900"
      }`}
      disabled={disabled}
      onClick={onClick}
    >
      <Workflow className={`size-3.5 shrink-0 ${hasRules ? "text-slate-700" : "text-slate-400"}`} aria-hidden="true" />
      {t("calculations.automation")}
      {hasRules && <span className="tabular-nums text-[11px] text-slate-500">{count}</span>}
    </Button>
  );
}
