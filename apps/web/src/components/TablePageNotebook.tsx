import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, ApiRequestError } from "@/lib/api";
import { isLocalMemoId } from "@/lib/local-mirror";
import { TableOption, TableSelect } from "./TableSelect";

const notebookKey = (memoId: string) => ["table-page-notebook", memoId];
const unavailable = (error: unknown) =>
  error instanceof ApiRequestError && error.code === "row_page_notebook_unavailable";

export function usePageNotebookSave(memoId: string) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const pending = useRef<Promise<boolean> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (id: string) => {
    setSaving(true);
    setError(null);
    try {
      const result = await api.setTablePageNotebook(memoId, id || null);
      const key = notebookKey(memoId);
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, result);
      return true;
    } catch (reason) {
      setError(unavailable(reason) ? t("structuredTable.pageNotebookUnavailable")
        : !navigator.onLine ? t("structuredTable.pageNotebookOffline") : t("structuredTable.pageNotebookSaveError"));
      return false;
    } finally {
      pending.current = null;
      setSaving(false);
    }
  };

  return {
    memoId, saving, error,
    change: (id: string) => { pending.current ??= save(id); },
    wait: () => pending.current,
    reportUnavailable: () => setError(t("structuredTable.pageNotebookUnavailable")),
  };
}

export type PageNotebookProps = Pick<ReturnType<typeof usePageNotebookSave>, "memoId" | "saving" | "error" | "change"> & {
  options: { id: string; selectLabel: string }[];
};

export function TablePageNotebook({ memoId, options, saving, error, change }: PageNotebookProps) {
  const { t } = useTranslation();
  const current = useQuery({
    queryKey: notebookKey(memoId),
    queryFn: () => api.getTablePageNotebook(memoId),
    enabled: !isLocalMemoId(memoId),
    retry: false,
    gcTime: 0,
  });
  const id = current.data?.notebookId;
  const missing = unavailable(current.error) || (id && !options.some(option => option.id === id));
  const label = t("structuredTable.pageNotebook");
  const placeholder = missing ? t("structuredTable.pageNotebookUnavailable")
    : current.data ? undefined
    : current.isFetching ? t("workspace.loading.settings")
    : current.isPaused || isLocalMemoId(memoId) || !navigator.onLine ? t("structuredTable.pageNotebookOffline")
    : t("structuredTable.pageNotebookLoadError");
  return (
    <div className="space-y-1 px-2.5 pb-1 text-xs">
      <div className="font-medium">{label}</div>
      <TableSelect aria-label={label} className="h-8 w-full text-xs"
        disabled={saving || current.isFetching || (!current.data && !missing)}
        value={missing ? "" : id ?? ""}
        placeholder={placeholder}
        onValueChange={change}>
        <TableOption value="">{t("structuredTable.pageNotebookFollow")}</TableOption>
        {options.map(option => <TableOption key={option.id} value={option.id}>{option.selectLabel}</TableOption>)}
      </TableSelect>
      <p className="text-muted-foreground" role="status">
        {saving ? t("structuredTable.saving") : error ?? placeholder ?? t("structuredTable.pageNotebookHint")}
      </p>
    </div>
  );
}
