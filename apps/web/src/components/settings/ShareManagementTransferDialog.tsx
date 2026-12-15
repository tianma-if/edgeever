import { useQuery } from "@tanstack/react-query";
import { FileText, Folder, LoaderCircle, NotebookText, Paperclip, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Notebook, ResourceFolderTreeItem, ShareManagementRecord } from "@edgeever/shared";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
      if (folder.parentId === null) {
        visit(folder.children, depth);
        continue;
      }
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
      <DialogContent className="esm-dialog esm-management-dialog esm-transfer-dialog" showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader className="esm-dialog-header">
          <div className="esm-dialog-heading">
            <DialogTitle className="esm-dialog-title">转存分享内容</DialogTitle>
            <DialogDescription className="esm-dialog-subtitle">
              已选择 {records.length} 项，确认目标位置后将创建独立副本。
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <button type="button" className="esm-button icon-only subtle" aria-label="关闭转存弹窗">
              <X className="esm-icon" />
            </button>
          </DialogClose>
        </DialogHeader>
        <div className="esm-transfer-body">
          {needsNotebook ? (
            <label className="esm-transfer-section esm-dialog-field">
              <span className="esm-dialog-field-label"><NotebookText className="esm-icon esm-icon-xs" />目标笔记本</span>
              {notebooksQuery.isPending ? (
                <span className="esm-dialog-section-copy flex min-h-[34px] items-center gap-2"><LoaderCircle className="esm-icon esm-icon-xs esm-spin" />正在加载笔记本</span>
              ) : (
                <select
                  className="esm-dialog-select"
                  value={targetNotebookId}
                  onChange={(event) => setTargetNotebookId(event.target.value)}
                >
                  <option value="">请选择目标笔记本</option>
                  {notebooks.map((notebook) => <option key={notebook.id} value={notebook.id}>{notebook.label}</option>)}
                </select>
              )}
              <span className="esm-dialog-section-copy flex items-center gap-1.5"><FileText className="esm-icon esm-icon-xs" />笔记本会保留原有层级并放在所选笔记本下。</span>
            </label>
          ) : null}
          {needsFolder ? (
            <label className="esm-transfer-section esm-dialog-field">
              <span className="esm-dialog-field-label"><Folder className="esm-icon esm-icon-xs" />目标附件文件夹</span>
              {foldersQuery.isPending ? (
                <span className="esm-dialog-section-copy flex min-h-[34px] items-center gap-2"><LoaderCircle className="esm-icon esm-icon-xs esm-spin" />正在加载文件夹</span>
              ) : (
                <select
                  className="esm-dialog-select"
                  value={targetFolderId}
                  onChange={(event) => setTargetFolderId(event.target.value)}
                >
                  <option value="">附件库根目录</option>
                  {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.label}</option>)}
                </select>
              )}
              <span className="esm-dialog-section-copy flex items-center gap-1.5"><Paperclip className="esm-icon esm-icon-xs" />共享文件夹会递归复制为一个新的文件夹。</span>
            </label>
          ) : null}
        </div>
        <footer className="esm-dialog-footer">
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
