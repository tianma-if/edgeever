import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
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
  const saveKey = ["table-page-notebook-save", memoId];
  type SaveState = { pending: Promise<boolean> | null; error: string | null };
  const { data } = useQuery<SaveState>({ queryKey: saveKey, queryFn: skipToken });
  const wait = () => client.getQueryData<SaveState>(saveKey)?.pending;
  const finish = (error: string | null) => {
    client.setQueryData<SaveState>(saveKey, { pending: null, error });
  };

  const save = async (id: string) => {
    try {
      const result = await api.setTablePageNotebook(memoId, id || null);
      const key = notebookKey(memoId);
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, result);
      finish(null);
      return true;
    } catch (reason) {
      finish(unavailable(reason) ? t("structuredTable.pageNotebookUnavailable")
        : !navigator.onLine ? t("structuredTable.pageNotebookOffline") : t("structuredTable.pageNotebookSaveError"));
      return false;
    }
  };

  return {
    memoId, saving: Boolean(data?.pending), error: data?.error ?? null,
    change: (id: string) => {
      if (!wait()) client.setQueryData<SaveState>(saveKey, { pending: save(id), error: null });
    },
    wait,
    reportUnavailable: () => {
      if (!wait()) finish(t("structuredTable.pageNotebookUnavailable"));
    },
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
