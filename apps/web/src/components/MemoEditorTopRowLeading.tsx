import type { ReactNode } from "react";
import { Maximize2, Minimize2, MoveHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DesktopFocusWidth } from "@/lib/app-helpers";
import { cn } from "@/lib/utils";

const FOCUS_WIDTH_OPTIONS: ReadonlyArray<{ value: DesktopFocusWidth; labelKey: string }> = [
  { value: "standard", labelKey: "editor.focusWidthStandard" },
  { value: "wide", labelKey: "editor.focusWidthWide" },
  { value: "full", labelKey: "editor.focusWidthFull" },
];

export const MemoEditorFocusWidthMenu = ({
  value,
  onChange,
}: {
  value: DesktopFocusWidth;
  onChange: (width: DesktopFocusWidth) => void;
}) => {
  const { t } = useTranslation();
  const focusWidthLabel = t("editor.focusWidth");

  return (
    <div className="hidden shrink-0 items-center lg:flex">
      <DropdownMenu>
        <IconTooltip label={focusWidthLabel}>
          <DropdownMenuTrigger asChild>
            <Button
              className="h-8 w-8 text-slate-500"
              size="icon"
              variant="ghost"
              type="button"
              aria-label={focusWidthLabel}
              data-testid="focus-width-trigger"
            >
              <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
        </IconTooltip>
        <DropdownMenuContent align="end" className="min-w-40">
          {FOCUS_WIDTH_OPTIONS.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={value === option.value}
              onSelect={() => onChange(option.value)}
            >
              {t(option.labelKey)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export const MemoEditorFocusModeButton = ({
  desktopFocusMode,
  onToggleDesktopFocusMode,
}: {
  desktopFocusMode: boolean;
  onToggleDesktopFocusMode: () => void;
}) => {
  const { t } = useTranslation();
  const focusModeLabel = t(desktopFocusMode ? "editor.exitFocusMode" : "editor.enterFocusMode");

  return (
    <div className="hidden shrink-0 items-center lg:flex">
      <IconTooltip label={focusModeLabel}>
        <Button
          className="h-8 w-8 text-slate-500"
          size="icon"
          variant={desktopFocusMode ? "soft" : "ghost"}
          aria-label={focusModeLabel}
          aria-pressed={desktopFocusMode}
          onClick={onToggleDesktopFocusMode}
        >
          {desktopFocusMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </Button>
      </IconTooltip>
    </div>
  );
};

export const MemoEditorTopRowLeading = ({
  className,
  mobileBackButton,
  titleInput,
}: {
  className?: string;
  mobileBackButton?: ReactNode;
  titleInput?: ReactNode;
}) => (
  <div data-editor-top-row-leading className={cn("flex min-w-0 basis-full items-center gap-2 text-sm sm:flex-1", className)}>
    {mobileBackButton}
    {titleInput && <div data-editor-title-slot className="min-w-0 flex-1">{titleInput}</div>}
  </div>
);
