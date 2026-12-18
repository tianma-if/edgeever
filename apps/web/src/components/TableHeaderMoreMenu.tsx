import { useRef, useState } from "react";
import { FileSpreadsheet, FileText, Form, Loader2, MoreHorizontal, Plus, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { NamedTableView, TableDocument, TableRecord } from "@edgeever/shared";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { exportTableToCsv, exportTableToXlsx } from "@/lib/table-export";

export function TableHeaderMoreMenu({
  document,
  records,
  view,
  title,
  readOnly,
  recordLimitReached,
  formAccepting,
  canOpenAutomation,
  automationCount,
  onAddRecord,
  onOpenForm,
  onOpenAutomation,
  onError,
}: {
  document: TableDocument;
  records: TableRecord[];
  view: NamedTableView | undefined;
  title: string;
  readOnly: boolean;
  recordLimitReached: boolean;
  formAccepting: boolean;
  canOpenAutomation: boolean;
  automationCount: number;
  onAddRecord: () => void;
  onOpenForm: () => void;
  onOpenAutomation: () => void;
  onError?: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const skipCloseFocusRef = useRef(false);

  const runDialogAction = (action: () => void) => {
    skipCloseFocusRef.current = true;
    action();
  };

  const handleXlsx = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await exportTableToXlsx(document, records, view, title, t("structuredTable.name"));
    } catch (error) {
      onError?.(error instanceof Error ? error.message : t("structuredTable.exportFailed"));
    } finally {
      setExporting(false);
    }
  };

  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <Tooltip open={!menuOpen && tooltipOpen} onOpenChange={setTooltipOpen}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              aria-label={t("structuredTable.moreActions")}
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{t("structuredTable.moreActions")}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className="w-48"
        onCloseAutoFocus={(event) => {
          if (!skipCloseFocusRef.current) return;
          skipCloseFocusRef.current = false;
          event.preventDefault();
        }}
      >
        <DropdownMenuItem
          className="gap-2"
          disabled={readOnly || recordLimitReached}
          onSelect={() => runDialogAction(onAddRecord)}
        >
          <Plus className="size-4 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">
            {t(recordLimitReached ? "structuredTable.recordLimit" : "structuredTable.addRecord")}
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="gap-2"
          disabled={readOnly}
          onSelect={() => runDialogAction(onOpenForm)}
        >
          <Form className="size-4 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">
            {t(formAccepting ? "structuredTable.formLive" : "structuredTable.openForm")}
          </span>
          {formAccepting && (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
          )}
        </DropdownMenuItem>
        <DropdownMenuItem
          className="gap-2"
          disabled={readOnly || !canOpenAutomation}
          onSelect={() => runDialogAction(onOpenAutomation)}
        >
          <Zap className="size-4 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{t("calculations.automation")}</span>
          {automationCount > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">{automationCount}</span>
          )}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="gap-2"
          disabled={exporting}
          onSelect={() => exportTableToCsv(document, records, title, t("structuredTable.name"))}
        >
          <FileText className="size-4 text-muted-foreground" />
          {t("structuredTable.exportCsv")}
        </DropdownMenuItem>
        <DropdownMenuItem
          className="gap-2"
          disabled={exporting}
          onSelect={() => { void handleXlsx(); }}
        >
          {exporting ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <FileSpreadsheet className="size-4 text-muted-foreground" />}
          {t("structuredTable.exportXlsx")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
