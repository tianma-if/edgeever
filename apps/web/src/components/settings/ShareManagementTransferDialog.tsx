import { useQuery } from "@tanstack/react-query";
import { FileText, Folder, LoaderCircle, NotebookText, Paperclip } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Notebook, ResourceFolderTreeItem, ShareManagementRecord } from "@edgeever/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";

type FolderOption = {
  id: string;
  label: string;
};

const flattenNotebooks = (notebooks: Notebook[]) => {
  const byParent = new Map<string | null, Notebook[]>();
  for (const notebook of notebooks) {
    const siblings = byParent.get(notebook.parentId) ?? [];
    siblings.push(notebook);
    byParent.set(notebook.parentId, siblings);
  }
  for (const siblings of byParent.values()) siblings.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const result: Array<{ id: string; label: string }> = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const notebook of byParent.get(parentId) ?? []) {
      result.push({ id: notebook.id, label: `${"　".repeat(depth)}${notebook.name}` });
      visit(notebook.id, depth + 1);
    }
  };
  visit(null, 0);
  return result;
};

const flattenFolders = (folders: ResourceFolderTreeItem[]) => {
  const result: FolderOption[] = [];
  const visit = (items: ResourceFolderTreeItem[], depth: number) => {
    for (const folder of items) {
      result.push({ id: folder.id, label: `${"　".repeat(depth)}${folder.name}` });
      visit(folder.children, depth + 1);
    }
  };
  visit(folders, 0);
  return result;
};

export const ShareManagementTransferDialog = ({
  records,
  open,
  onOpenChange,
  onConfirm,
}: {
  records: ShareManagementRecord[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (target: { targetNotebookId?: string | null; targetFolderId?: string | null }) => Promise<void>;
}) => {
  const [targetNotebookId, setTargetNotebookId] = useState("");
  const [targetFolderId, setTargetFolderId] = useState("");
  const [working, setWorking] = useState(false);
  const needsNotebook = records.some((record) => record.kind === "note" || record.kind === "notebook");
  const needsFolder = records.some((record) => record.kind === "asset");

  const notebooksQuery = useQuery({
    queryKey: ["share-management-transfer-notebooks"],
    queryFn: () => api.listNotebooks(),
    enabled: open && needsNotebook,
    retry: false,
  });
  const foldersQuery = useQuery({
    queryKey: ["share-management-transfer-folders"],
    queryFn: () => api.listResourceFolderTree(),
    enabled: open && needsFolder,
    retry: false,
  });
  const notebooks = useMemo(() => flattenNotebooks(notebooksQuery.data?.notebooks ?? []), [notebooksQuery.data?.notebooks]);
  const folders = useMemo(() => flattenFolders(foldersQuery.data?.folders ?? []), [foldersQuery.data?.folders]);

  useEffect(() => {
    if (!open) return;
    setTargetNotebookId((current) => current || notebooks[0]?.id || "");
    setTargetFolderId("");
    setWorking(false);
  }, [notebooks, open]);

  const submit = async () => {
    if (needsNotebook && !targetNotebookId) return;
    setWorking(true);
    try {
      await onConfirm({
        targetNotebookId: needsNotebook ? targetNotebookId : null,
        targetFolderId: needsFolder ? targetFolderId || null : null,
      });
      onOpenChange(false);
    } finally {
      setWorking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!working) onOpenChange(next); }}>
      <DialogContent className="esm-dialog w-[calc(100%-2rem)] max-w-[520px] p-0" aria-describedby={undefined}>
        <DialogHeader className="border-b border-slate-100 px-5 py-4 text-left">
          <DialogTitle className="text-base font-semibold text-slate-900">转存分享内容</DialogTitle>
          <DialogDescription className="text-xs leading-5 text-slate-500">
            已选择 {records.length} 项，确认目标位置后将创建独立副本。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 px-5 py-4">
          {needsNotebook ? (
            <label className="block space-y-2">
              <span className="flex items-center gap-2 text-xs font-medium text-slate-800"><NotebookText className="h-4 w-4 text-slate-500" />目标笔记本</span>
              {notebooksQuery.isPending ? (
                <span className="flex h-9 items-center gap-2 rounded-md border border-slate-200 px-3 text-xs text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />正在加载笔记本</span>
              ) : (
                <select
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-800 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-300/40"
                  value={targetNotebookId}
                  onChange={(event) => setTargetNotebookId(event.target.value)}
                >
                  <option value="">请选择目标笔记本</option>
                  {notebooks.map((notebook) => <option key={notebook.id} value={notebook.id}>{notebook.label}</option>)}
                </select>
              )}
              <span className="flex items-center gap-1.5 text-[11px] text-slate-500"><FileText className="h-3.5 w-3.5" />笔记本会保留原有层级并放在所选笔记本下。</span>
            </label>
          ) : null}
          {needsFolder ? (
            <label className="block space-y-2">
              <span className="flex items-center gap-2 text-xs font-medium text-slate-800"><Folder className="h-4 w-4 text-slate-500" />目标附件文件夹</span>
              {foldersQuery.isPending ? (
                <span className="flex h-9 items-center gap-2 rounded-md border border-slate-200 px-3 text-xs text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />正在加载文件夹</span>
              ) : (
                <select
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-800 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-300/40"
                  value={targetFolderId}
                  onChange={(event) => setTargetFolderId(event.target.value)}
                >
                  <option value="">附件库根目录</option>
                  {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.label}</option>)}
                </select>
              )}
              <span className="flex items-center gap-1.5 text-[11px] text-slate-500"><Paperclip className="h-3.5 w-3.5" />共享文件夹会递归复制为一个新的文件夹。</span>
            </label>
          ) : null}
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button type="button" className="esm-button" disabled={working} onClick={() => onOpenChange(false)}>取消</button>
          <button
            type="button"
            className="esm-button primary"
            disabled={working || (needsNotebook && !targetNotebookId) || (needsNotebook && notebooksQuery.isError) || (needsFolder && foldersQuery.isError)}
            onClick={() => void submit()}
          >
            {working ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
            确认转存
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
};
