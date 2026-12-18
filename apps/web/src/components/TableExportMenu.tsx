import { useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { NamedTableView, TableDocument, TableRecord } from "@edgeever/shared";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { exportTableToCsv, exportTableToXlsx } from "@/lib/table-export";

export function TableExportMenu({
  document,
  records,
  view,
  title,
  onError,
}: {
  document: TableDocument;
  records: TableRecord[];
  view: NamedTableView | undefined;
  title: string;
  onError?: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [exporting, setExporting] = useState(false);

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
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={exporting}>
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          {t("structuredTable.export")}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem
          className="gap-2"
          onSelect={() => exportTableToCsv(document, records, title, t("structuredTable.name"))}
        >
          <FileText className="size-4" />
          {t("structuredTable.exportCsv")}
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2" onSelect={() => { void handleXlsx(); }}>
          <FileSpreadsheet className="size-4" />
          {t("structuredTable.exportXlsx")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
