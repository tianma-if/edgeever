import {
  Component,
  FileCode2,
  FileText,
  GitFork,
  Image as ImageIcon,
  LayoutTemplate,
  PenTool,
  PieChart,
  Table2,
  Upload,
  Workflow,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { NoteCreateKind } from "@edgeever/shared";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

const GROUP_LABEL_CLASS = "px-2 py-1 text-[11px] font-medium leading-4 text-slate-500";
const MENU_ITEM_CLASS = "gap-2 text-xs leading-5";

export const CreateMemoTypeItems = ({
  onCreateMemo,
  onOpenTemplates,
  onOpenImport,
}: {
  onCreateMemo: (kind?: NoteCreateKind) => void;
  onOpenTemplates?: () => void;
  onOpenImport?: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel className={GROUP_LABEL_CLASS}>{t("diagram.createGroups.docsAndData")}</DropdownMenuLabel>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo()}>
          <FileText className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("diagram.normalNote")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("table")}>
          <Table2 className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("structuredTable.name")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("html")}>
          <FileCode2 className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("html.name")}</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>

      <DropdownMenuSeparator />

      <DropdownMenuGroup>
        <DropdownMenuLabel className={GROUP_LABEL_CLASS}>{t("diagram.createGroups.diagramsAndWhiteboard")}</DropdownMenuLabel>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("mind-map")}>
          <GitFork className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("diagram.mindMap")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("flowchart")}>
          <Workflow className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("diagram.flowchart")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("architecture")}>
          <Component className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("diagram.architecture")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("whiteboard")}>
          <PenTool className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("whiteboard.menuLabel")}</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>

      <DropdownMenuSeparator />

      <DropdownMenuGroup>
        <DropdownMenuLabel className={GROUP_LABEL_CLASS}>{t("diagram.createGroups.visuals")}</DropdownMenuLabel>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("infographic")}>
          <PieChart className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("infographic.name")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={() => onCreateMemo("poster")}>
          <ImageIcon className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("poster.name")}</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>

      {(onOpenTemplates || onOpenImport) && (
        <>
          <DropdownMenuSeparator />
          {onOpenTemplates && (
            <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={onOpenTemplates}>
              <LayoutTemplate className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t("templates.useTemplate")}</span>
            </DropdownMenuItem>
          )}
          {onOpenImport && (
            <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={onOpenImport}>
              <Upload className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t("noteImport.importNotes")}</span>
            </DropdownMenuItem>
          )}
        </>
      )}
    </>
  );
};
