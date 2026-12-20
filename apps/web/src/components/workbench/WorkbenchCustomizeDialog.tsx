import type { PluginWorkbenchWidgetIcon } from "@edgeever/plugin-api";
import type { WorkbenchWidgetPlacement, WorkbenchWidgetSize } from "@edgeever/shared";
import { ArrowDown, ArrowUp, Puzzle, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { WorkbenchWidgetIcon } from "./WorkbenchWidgetIcon";

export interface CustomizableWorkbenchWidgetItem {
  key: string;
  title: string;
  description?: string;
  sourceLabel: string;
  icon?: PluginWorkbenchWidgetIcon;
  allowedSizes: readonly WorkbenchWidgetSize[];
  placement: WorkbenchWidgetPlacement;
}

export const WorkbenchCustomizeDialog = ({
  open,
  onOpenChange,
  openOnStartup,
  onToggleOpenOnStartup,
  items,
  onToggleVisible,
  onChangeSize,
  onMove,
  onReset,
  onOpenPluginMarketplace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openOnStartup: boolean;
  onToggleOpenOnStartup: (enabled: boolean) => void;
  items: readonly CustomizableWorkbenchWidgetItem[];
  onToggleVisible: (key: string, visible: boolean) => void;
  onChangeSize: (key: string, size: WorkbenchWidgetSize) => void;
  onMove: (key: string, direction: "up" | "down") => void;
  onReset: () => void;
  onOpenPluginMarketplace: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("workbench.customizeTitle")}</DialogTitle>
          <DialogDescription>{t("workbench.customizeDescription")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900">{t("workbench.openOnStartupTitle")}</div>
              <p className="mt-0.5 text-xs text-slate-500">{t("workbench.openOnStartupDescription")}</p>
            </div>
            <Switch
              checked={openOnStartup}
              onCheckedChange={onToggleOpenOnStartup}
              aria-label={t("workbench.openOnStartupTitle")}
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-500">{t("workbench.widgetsSectionTitle")}</div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-card">
              {items.map((item, index) => (
                <div key={item.key} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <WorkbenchWidgetIcon icon={item.icon} className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900">{item.title}</span>
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          {item.sourceLabel}
                        </span>
                      </div>
                      {item.description ? (
                        <p className="truncate text-[11px] text-slate-500">{item.description}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.allowedSizes.length > 1 ? (
                      <Select
                        value={item.placement.size}
                        onValueChange={(nextSize) => onChangeSize(item.key, nextSize as WorkbenchWidgetSize)}
                      >
                        <SelectTrigger aria-label={t("workbench.sizeLabel")} className="h-7 w-24 bg-card text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {item.allowedSizes.map((sizeOption) => (
                            <SelectItem key={sizeOption} value={sizeOption} className="text-xs">
                              {t(`workbench.sizes.${sizeOption}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : null}

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-slate-500"
                          disabled={index === 0}
                          aria-label={t("workbench.moveUp")}
                          onClick={() => onMove(item.key, "up")}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("workbench.moveUp")}</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-slate-500"
                          disabled={index === items.length - 1}
                          aria-label={t("workbench.moveDown")}
                          onClick={() => onMove(item.key, "down")}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("workbench.moveDown")}</TooltipContent>
                    </Tooltip>

                    <Switch
                      checked={item.placement.visible}
                      onCheckedChange={(checked) => onToggleVisible(item.key, checked)}
                      aria-label={item.title}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" className="gap-1.5 text-xs" onClick={onReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              {t("workbench.resetLayout")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="gap-1.5 text-xs text-slate-600"
              onClick={() => {
                onOpenChange(false);
                onOpenPluginMarketplace();
              }}
            >
              <Puzzle className="h-3.5 w-3.5" />
              {t("workbench.browsePluginWidgets")}
            </Button>
          </div>
          <Button type="button" size="sm" variant="solid" className="text-xs" onClick={() => onOpenChange(false)}>
            {t("workbench.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
