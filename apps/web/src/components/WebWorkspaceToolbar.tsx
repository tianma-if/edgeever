import type { ReactNode } from "react";
import { Folder, PanelLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { MemoSummary, Notebook } from "@edgeever/shared";
import { buildNotebookTree, getNotebookSortComparator, readNotebookSortPreference, type NotebookNode } from "@/lib/app-helpers";
import { cn } from "@/lib/utils";
import { TreeMemoIcon } from "./NotebookTreeMemos";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

type RenderMemos = (notebookId: string, depth: "menu") => ReactNode;
const menuClass = "w-60 max-w-[100vw] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-xl";

const BreadcrumbLevel = ({ nodes, path, parent, renderMemos }: {
  nodes: NotebookNode[];
  path: Notebook[];
  parent?: Notebook;
  renderMemos: RenderMemos;
}) => (
  <>
    {nodes.map(node => (
      <DropdownMenuSub key={node.id}>
        <DropdownMenuSubTrigger className={cn("gap-2 rounded-md", path.some(item => item.id === node.id) && "edgeever-workspace-selection")}>
          <Folder className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className={menuClass}>
          <BreadcrumbLevel nodes={node.children} path={path} parent={node} renderMemos={renderMemos} />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ))}
    {parent && renderMemos(parent.id, "menu")}
  </>
);

// Resolve the clicked segment's siblings only while its menu is mounted.
const BreadcrumbMenu = ({ notebooks, path, index, renderMemos }: {
  notebooks: Notebook[];
  path: Notebook[];
  index: number;
  renderMemos: RenderMemos;
}) => {
  const { t } = useTranslation();
  let nodes = buildNotebookTree(notebooks, getNotebookSortComparator(readNotebookSortPreference()));
  for (const ancestor of path.slice(0, index)) {
    const parent = nodes.find(node => node.id === ancestor.id);
    // A cycle in an imported path has no root in the notebook tree.
    if (!parent) return <div role="alert" className="p-2 text-xs text-rose-700">{t("webTree.loadFailed")}</div>;
    nodes = parent.children;
  }
  return <BreadcrumbLevel nodes={nodes} path={path} parent={path[index - 1]} renderMemos={renderMemos} />;
};

export const WebWorkspaceToolbar = ({ onToggleNavigation, showNavigation, notebooks, path, title, memo, renderMemos, rootLabel, allNotes }: {
  allNotes: boolean;
  onToggleNavigation: () => void;
  showNavigation: boolean;
  notebooks: Notebook[];
  path: Notebook[];
  title: string;
  memo: MemoSummary | null;
  renderMemos?: RenderMemos;
  rootLabel: string;
}) => {
  const { t } = useTranslation();
  const navigation = showNavigation && (
    <Tooltip><TooltipTrigger asChild>
      <Button size="icon" variant="ghost" aria-label={t("webTree.navigation")} onClick={onToggleNavigation}><PanelLeft className="h-4 w-4" /></Button>
    </TooltipTrigger><TooltipContent>{t("webTree.navigation")}</TooltipContent></Tooltip>
  );
  if (allNotes) return <div className="flex h-10 items-center bg-card px-3">{navigation}</div>;

  const segments = path.map(notebook => notebook.name);
  if (title) segments.push(title);
  return (
    <header data-web-workspace-toolbar className="flex h-10 min-w-0 items-center gap-1 bg-[var(--workspace-editor)] px-3">
      {navigation}
      <nav aria-label={t("webTree.navigation")} className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-xs text-slate-500">
        {!segments.length && <span>{rootLabel}</span>}
        {segments.map((label, index) => (
          <span key={path[index]?.id ?? "memo"} className="flex min-w-0 items-center gap-1">
            {index > 0 && <span aria-hidden="true">/</span>}
            {renderMemos && (path.length > 0 || !memo) ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 hover:bg-workspace-hover data-[state=open]:bg-workspace-selection">
                    {index === path.length && memo && <TreeMemoIcon memo={memo} />}
                    <span className={cn("truncate", index === path.length && "text-slate-800")}>{label}</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className={menuClass}>
                  <BreadcrumbMenu notebooks={notebooks} path={path} index={index} renderMemos={renderMemos} />
                </DropdownMenuContent>
              </DropdownMenu>
            ) : <span className="truncate">{label}</span>}
          </span>
        ))}
      </nav>
    </header>
  );
};
