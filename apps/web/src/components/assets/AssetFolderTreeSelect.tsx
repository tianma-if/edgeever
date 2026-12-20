import { Folder, FolderOpen } from "lucide-react";
import { useMemo } from "react";
import type { ResourceFolderTreeItem } from "@edgeever/shared";
import { DARK_ACTION_SURFACE_CLASS_NAME } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type AssetFolderTreeRow = {
  folder: ResourceFolderTreeItem;
  depth: number;
};

export const flattenAssetFolderTree = (
  folders: ResourceFolderTreeItem[],
  depth = 0,
): AssetFolderTreeRow[] => folders.flatMap((folder) => [
  { folder, depth },
  ...flattenAssetFolderTree(folder.children, depth + 1),
]);

export const collectAssetFolderDescendantIds = (
  folders: ResourceFolderTreeItem[],
): Set<string> => {
  const ids = new Set<string>();
  const visit = (items: ResourceFolderTreeItem[]) => {
    items.forEach((item) => {
      ids.add(item.id);
      visit(item.children);
    });
  };
  visit(folders);
  return ids;
};

export const AssetFolderTreeSelect = ({
  folders,
  value,
  onChange,
  disabledIds,
  ariaLabel,
  className,
}: {
  folders: ResourceFolderTreeItem[];
  value: string | null;
  onChange: (folderId: string) => void;
  disabledIds?: ReadonlySet<string>;
  ariaLabel: string;
  className?: string;
}) => {
  const rows = useMemo(() => flattenAssetFolderTree(folders), [folders]);

  return (
    <div
      role="tree"
      aria-label={ariaLabel}
      className={cn("max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-card p-1", className)}
    >
      {rows.map(({ folder, depth }) => {
        const selected = folder.id === value;
        const disabled = disabledIds?.has(folder.id) ?? false;
        return (
          <button
            key={folder.id}
            type="button"
            role="treeitem"
            aria-selected={selected}
            disabled={disabled}
            className={cn(
              "flex h-9 w-full items-center gap-2 rounded-md pr-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
              selected
                ? "bg-primary font-medium text-primary-foreground"
                : "text-slate-700 hover:bg-slate-100",
              selected && DARK_ACTION_SURFACE_CLASS_NAME,
              disabled && "cursor-not-allowed opacity-40",
            )}
            style={{ paddingLeft: `${8 + depth * 18}px` }}
            onClick={() => onChange(folder.id)}
          >
            {selected ? <FolderOpen className="h-4 w-4 shrink-0" /> : <Folder className="h-4 w-4 shrink-0" />}
            <span className="truncate">{folder.name}</span>
          </button>
        );
      })}
    </div>
  );
};
