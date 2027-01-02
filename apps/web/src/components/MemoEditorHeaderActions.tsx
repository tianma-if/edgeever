import { useRef, type ReactNode } from "react";
import { MoreHorizontal, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { cn } from "@/lib/utils";

export const MemoEditorHeaderActions = ({
  moreButtonClassName,
  moreMenuClassName,
  moreMenuItems,
  onMoreMenuOpenChange,
  onOpenExecutionCenter,
  onSearch,
  textNoteActions,
  textNoteMenuItems,
}: {
  moreButtonClassName?: string;
  moreMenuClassName?: string;
  moreMenuItems: ReactNode;
  onMoreMenuOpenChange?: (open: boolean) => void;
  onOpenExecutionCenter: () => void;
  onSearch?: () => void;
  textNoteActions?: ReactNode;
  textNoteMenuItems?: ReactNode;
}) => {
  const { t } = useTranslation();
  const suppressCloseAutoFocusRef = useRef(false);

  return (
    <>
      {textNoteActions}
      {onSearch && (
        <IconTooltip label={t("editor.searchCurrentMemo")}>
          <Button
            type="button"
            className="hidden h-8 w-8 sm:inline-flex"
            size="icon"
            variant="ghost"
            aria-label={t("editor.searchCurrentMemo")}
            onClick={onSearch}
          >
            <Search className="h-4 w-4" />
          </Button>
        </IconTooltip>
      )}
      <ExecutionCenterButton className="h-8 w-8" onClick={onOpenExecutionCenter} />
      <DropdownMenu onOpenChange={onMoreMenuOpenChange}>
        <IconTooltip label={t("editor.more")}><DropdownMenuTrigger asChild>
          <Button
            className={moreButtonClassName}
            size="icon"
            variant="ghost"
            aria-label={t("editor.moreAria")}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger></IconTooltip>
        <DropdownMenuContent
          align="end"
          className={cn("border border-slate-200 bg-card py-1 shadow-md", moreMenuClassName)}
          onCloseAutoFocus={(event) => {
            if (!suppressCloseAutoFocusRef.current) return;
            suppressCloseAutoFocusRef.current = false;
            event.preventDefault();
            onSearch?.();
          }}
        >
          {textNoteMenuItems}
          {onSearch ? (
            <DropdownMenuItem
              className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs text-slate-700 hover:bg-slate-50 cursor-pointer outline-none"
              onSelect={() => {
                suppressCloseAutoFocusRef.current = true;
                onSearch();
              }}
            >
              <Search className="h-4 w-4 text-slate-500" />
              {t("editor.searchCurrentMemo")}
            </DropdownMenuItem>
          ) : null}
          {moreMenuItems}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};
