import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";
import {
  DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger,
} from "./ui/dropdown-menu";

export const memoNotebookSitesQueryKey = (memoId: string) => ["memo-notebook-sites", getConfiguredDesktopApiBaseUrl(), memoId] as const;

type NotebookSite = { notebookId: string; notebookName: string; excluded: boolean };

const useMemoNotebookSites = (memoId: string) => {
  const client = useQueryClient();
  const baseUrl = getConfiguredDesktopApiBaseUrl();
  const queryKey = memoNotebookSitesQueryKey(memoId);
  const query = useQuery({
    queryKey,
    queryFn: () => api.getMemoNotebookSites(memoId),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const change = useMutation({
    mutationFn: ({ notebookId, excluded }: { notebookId: string; excluded: boolean }) => api.setNotebookSiteExclusion(notebookId, memoId, excluded),
    onSuccess: async (_, { notebookId }) => {
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: ["notebook-site-memos"] }),
        client.invalidateQueries({ queryKey: ["notebook-share", baseUrl, notebookId] }),
      ]);
    },
  });
  const sites = query.data?.sites ?? [];
  return { query, change, sites, busy: change.isPending || query.isFetching };
};

const SitesSwitchRow = ({ site, label, busy, className, onToggle }: {
  site: NotebookSite;
  label: string;
  busy: boolean;
  className: string;
  onToggle: (notebookId: string, excluded: boolean) => void;
}) => (
  <label className={className}>
    <span className="min-w-0 break-words">{label}</span>
    <Switch aria-label={label} checked={!site.excluded} disabled={busy} onCheckedChange={(checked) => onToggle(site.notebookId, !checked)} />
  </label>
);

type SitesState = {
  loading: boolean;
  failed: boolean;
  saved: boolean;
  changeError: string | null;
  sites: NotebookSite[];
  busy: boolean;
  onRetry: () => void;
  onToggle: (notebookId: string, excluded: boolean) => void;
};

/** Single loading / error / row / mutation-feedback structure for the label+Switch surfaces. */
const SitesList = ({ state, variant }: { state: SitesState; variant: "sheet" | "dialog" }) => {
  const { t } = useTranslation();
  const isSheet = variant === "sheet";
  return <>
    {state.loading ? <p role={isSheet ? undefined : "status"} className={isSheet ? "py-2 text-xs text-slate-500" : "text-sm text-muted-foreground"}>{t("sharing.publicLoading")}</p>
      : state.failed ? <div className={isSheet ? "flex items-center justify-between gap-3 py-2" : "space-y-2"}>
        <p role="alert" className="text-xs text-destructive">{t("sharing.error")}</p>
        <Button type="button" size="sm" variant="outline" onClick={state.onRetry}>{t("sharing.retry")}</Button>
      </div>
        : state.sites.map((site) => <SitesSwitchRow
          key={site.notebookId}
          site={site}
          label={t("notebookSite.showInSite", { name: site.notebookName })}
          busy={state.busy}
          className={isSheet ? "flex min-h-11 items-center justify-between gap-3 text-sm text-slate-800" : "flex items-center justify-between gap-3 text-sm"}
          onToggle={state.onToggle}
        />)}
    {!isSheet && state.saved ? <p role="status" className="text-xs text-muted-foreground">{t("notebookSite.contentSaved")}</p> : null}
    {state.changeError ? <p role="alert" className={isSheet ? "break-words py-1 text-xs text-destructive" : "break-words text-xs text-destructive"}>{state.changeError}</p> : null}
  </>;
};

export const MemoNotebookSites = ({ memoId, presentation = "dialog" }: {
  memoId: string;
  presentation?: "dialog" | "menu" | "sheet";
}) => {
  const { t } = useTranslation();
  const { query, change, sites, busy } = useMemoNotebookSites(memoId);
  if (query.isSuccess && sites.length === 0) return null;
  const state: SitesState = {
    loading: query.isPending,
    failed: query.isError,
    saved: change.isSuccess,
    changeError: change.isError ? change.error.message : null,
    sites,
    busy,
    onRetry: () => void query.refetch(),
    onToggle: (notebookId, excluded) => change.mutate({ notebookId, excluded }),
  };
  if (presentation === "menu") return <DropdownMenuSub>
    <DropdownMenuSubTrigger className="gap-2 px-3"><Globe className="size-4 shrink-0" />{t("notebookSite.noteSites")}</DropdownMenuSubTrigger>
    <DropdownMenuSubContent className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto" collisionPadding={12}>
      {state.loading ? <DropdownMenuItem disabled>{t("sharing.publicLoading")}</DropdownMenuItem>
        : state.failed ? <>
          <DropdownMenuLabel className="font-normal text-destructive">{t("sharing.error")}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={(event) => { event.preventDefault(); state.onRetry(); }}>{t("sharing.retry")}</DropdownMenuItem>
        </> : state.sites.map((site) => <DropdownMenuCheckboxItem key={site.notebookId} checked={!site.excluded} disabled={state.busy}
          aria-label={t("notebookSite.showInSite", { name: site.notebookName })}
          className="break-words whitespace-normal"
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={(checked) => state.onToggle(site.notebookId, !checked)}>
          {site.notebookName}
        </DropdownMenuCheckboxItem>)}
      {state.changeError && <DropdownMenuLabel role="alert" className="break-words font-normal text-destructive">{state.changeError}</DropdownMenuLabel>}
    </DropdownMenuSubContent>
  </DropdownMenuSub>;
  if (presentation === "sheet") return <section className="border-t border-slate-100 px-3 pb-1 pt-2" aria-label={t("notebookSite.noteSites")}>
    <h3 className="flex items-center gap-1.5 pb-1 text-xs font-medium leading-4 text-slate-500">
      <Globe className="h-3.5 w-3.5 shrink-0" />{t("notebookSite.noteSites")}
    </h3>
    <SitesList state={state} variant="sheet" />
  </section>;
  return <section className="space-y-3 rounded-lg border p-3" aria-label={t("notebookSite.noteSites")}>
    <h2 className="text-sm font-semibold">{t("notebookSite.noteSites")}</h2>
    <p className="text-xs text-muted-foreground">{t("notebookSite.noteSitesHint")}</p>
    <SitesList state={state} variant="dialog" />
  </section>;
};
