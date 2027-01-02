import { ChevronDown, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { NoteCreateKind } from "@edgeever/shared";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CreateMemoTypeItems } from "./CreateMemoTypeItems";

export const CreateMemoButton = ({
  canCreateMemo,
  isCreatingMemo,
  onCreateMemo,
  onOpenTemplates,
  onOpenImport,
}: {
  canCreateMemo: boolean;
  isCreatingMemo: boolean;
  onCreateMemo: (kind?: NoteCreateKind) => void;
  onOpenTemplates: () => void;
  onOpenImport: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="hidden shrink-0 px-3 pb-1.5 pt-1 lg:block">
      <div className="edgeever-create-memo-split flex overflow-hidden rounded-xl border border-slate-200/90 bg-card shadow-[0_4px_12px_rgba(15,23,42,0.05)] transition-shadow duration-200 hover:shadow-[0_6px_16px_rgba(15,23,42,0.08)]">
        <button
          className="group flex h-10 max-w-[calc(100%-2.25rem)] shrink-0 items-center gap-2 px-2 text-left transition-colors duration-150 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          type="button"
          aria-label={t("notebookPane.newMemo")}
          onClick={() => onCreateMemo()}
          disabled={!canCreateMemo || isCreatingMemo}
        >
          <span className="edgeever-create-memo-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-full shadow-[0_4px_10px_rgb(var(--edgeever-theme-create-memo-button-rgb,var(--brand-green-rgb))/0.22)] transition-transform duration-150 group-hover:scale-[1.03] group-focus-visible:ring-2 group-focus-visible:ring-slate-900/20 group-focus-visible:ring-offset-2">
            <Plus className="h-4 w-4" />
          </span>
          <span className="whitespace-nowrap text-xs font-semibold text-slate-950">{t("notebookPane.newMemo")}</span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="group relative flex h-10 min-w-9 flex-1 items-center justify-center gap-0.5 px-1.5 text-xs font-medium text-slate-600 transition-colors before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-[var(--workspace-divider)] hover:bg-workspace-hover hover:text-slate-950 focus-visible:bg-workspace-hover focus-visible:text-slate-950 focus-visible:outline-none data-[state=open]:bg-workspace-selection data-[state=open]:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
              aria-label={t("diagram.createType")}
              disabled={!canCreateMemo || isCreatingMemo}
            >
              <span className="edgeever-create-memo-split__more-label min-w-0 truncate">{t("diagram.moreTypes")}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={8} className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto">
            <CreateMemoTypeItems
              onCreateMemo={onCreateMemo}
              onOpenTemplates={onOpenTemplates}
              onOpenImport={onOpenImport}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
};
