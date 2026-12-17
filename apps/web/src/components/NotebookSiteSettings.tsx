import { useMutation, useQuery } from "@tanstack/react-query";
import {
  getMemoDisplayTitle,
  isValidShareAddress,
  readNotebookSiteSettings,
  SHARE_ADDRESS_MAX_LENGTH,
  type NotebookShare,
  type NotebookSiteSettings as SiteSettings,
} from "@edgeever/shared";
import { Check, FileText, ListTree, LoaderCircle, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { NotebookSiteMemoBrowser } from "./NotebookSiteMemoBrowser";
import { memoNotebookSitesQueryKey } from "./MemoNotebookSites";

export const NotebookSiteSettings = ({
  notebookId,
  share,
  showSlug = true,
  embedded = false,
  active = true,
  onSaved,
}: {
  notebookId: string;
  share: NotebookShare;
  showSlug?: boolean;
  embedded?: boolean;
  active?: boolean;
  onSaved: (data: { share: NotebookShare }) => void;
}) => {
  const { t } = useTranslation();
  const [settings, setSettings] = useState(() => share.siteSettings ?? readNotebookSiteSettings());
  const [slug, setSlug] = useState(share.siteSlug ?? "");
  const [choosingHome, setChoosingHome] = useState(false);
  const footerRef = useRef<HTMLTextAreaElement>(null);
  const normalizedSlug = slug.trim().toLowerCase();
  const currentSlug = (share.siteSlug ?? "").trim().toLowerCase();
  const slugChanged = normalizedSlug !== currentSlug;
  const slugInvalid = showSlug && normalizedSlug !== "" && slugChanged && !isValidShareAddress(normalizedSlug);
  const selectedHome = useQuery({
    queryKey: ["notebook-site-home-title", getConfiguredDesktopApiBaseUrl(), notebookId, settings.homeMemoId],
    queryFn: () => api.getMemo(settings.homeMemoId!),
    enabled: Boolean(settings.homeMemoId),
    retry: false,
  });
  const homeSites = useQuery({
    queryKey: memoNotebookSitesQueryKey(settings.homeMemoId ?? ""),
    queryFn: () => api.getMemoNotebookSites(settings.homeMemoId!),
    enabled: Boolean(settings.homeMemoId),
    retry: false,
    staleTime: 0,
  });
  const homeUnavailable = Boolean(settings.homeMemoId) && (
    [selectedHome.error, homeSites.error].some((error) => error instanceof ApiRequestError && error.status === 404)
    || (homeSites.isSuccess && !homeSites.data.sites.some((site) => site.notebookId === notebookId && !site.excluded))
  );
  const homeError = Boolean(settings.homeMemoId) && !homeUnavailable && (selectedHome.isError || homeSites.isError);
  const directorySelected = !settings.homeMemoId || homeUnavailable;
  const homepageNoteSelected = Boolean(settings.homeMemoId) && !homeUnavailable;
  const homepageNoteTitle = selectedHome.data?.memo
    ? getMemoDisplayTitle(selectedHome.data.memo.title, t("common.untitledMemo"))
    : t("notebookSite.homepageSelected");
  const save = useMutation({
    mutationFn: () => {
      const { homeMemoId, ...otherSettings } = settings;
      return api.updateNotebookSite(notebookId, {
        ...(showSlug && slugChanged ? { siteSlug: normalizedSlug || null } : {}),
        settings: {
          ...otherSettings,
          ...(homeMemoId !== share.siteSettings?.homeMemoId ? { homeMemoId } : {}),
        },
      });
    },
    onSuccess: onSaved,
  });
  const label = (key: string) => t(`notebookSite.${key}`);
  const submit = (event: FormEvent) => { event.preventDefault(); if (!slugInvalid) save.mutate(); };
  const edit = (patch: Partial<typeof settings>) => { setSettings((previous) => ({ ...previous, ...patch })); save.reset(); };

  const resizeFooter = () => {
    const element = footerRef.current;
    if (!element || !active) return;
    element.style.height = "auto";
    const nextHeight = Math.min(Math.max(element.scrollHeight + 2, 82), 320);
    element.style.height = `${nextHeight}px`;
    element.style.overflowY = element.scrollHeight > 320 ? "auto" : "hidden";
  };
  useEffect(() => {
    if (!active) return;
    if (typeof requestAnimationFrame !== "function") {
      resizeFooter();
      return;
    }
    const frame = requestAnimationFrame(resizeFooter);
    return () => cancelAnimationFrame(frame);
  }, [active, settings.footerText]);

  const form = (
    <form onSubmit={submit} className="space-y-3.5">
      <div className="space-y-1.5">
        <div className="text-xs font-medium leading-5 text-slate-800">{label("homepage")}</div>
        <div role="group" aria-label={label("homepage")} className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            aria-pressed={directorySelected}
            className={`group flex min-h-[58px] w-full cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${
              directorySelected
                ? "border-[var(--brand-green-border)] bg-[var(--brand-green-soft)]"
                : "border-slate-200 bg-card hover:border-slate-300 hover:bg-slate-50"
            }`}
            onClick={() => { if (settings.homeMemoId) edit({ homeMemoId: null }); }}
          >
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
                directorySelected
                  ? "border-[var(--brand-green-border)] bg-card text-[var(--brand-green-text)]"
                  : "border-slate-200 bg-slate-50 text-slate-500 group-hover:text-slate-700"
              }`}
            >
              <ListTree className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-5 text-slate-800">{label("directory")}</span>
              <span className="block truncate text-[11px] leading-4 text-slate-500">{label("useDirectory")}</span>
            </span>
            <span
              aria-hidden="true"
              className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${
                directorySelected
                  ? "border-[var(--brand-green-text)] bg-card text-[var(--brand-green-text)]"
                  : "border-slate-300 bg-card"
              }`}
            >
              {directorySelected ? <Check className="size-3 stroke-[2.5]" /> : null}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={homepageNoteSelected}
            className={`group flex min-h-[58px] w-full cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 ${
              homepageNoteSelected
                ? "border-[var(--brand-green-border)] bg-[var(--brand-green-soft)]"
                : "border-slate-200 bg-card hover:border-slate-300 hover:bg-slate-50"
            }`}
            onClick={() => setChoosingHome(true)}
          >
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
                homepageNoteSelected
                  ? "border-[var(--brand-green-border)] bg-card text-[var(--brand-green-text)]"
                  : "border-slate-200 bg-slate-50 text-slate-500 group-hover:text-slate-700"
              }`}
            >
              {homepageNoteSelected && selectedHome.isPending
                ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                : <FileText className="size-4" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-5 text-slate-800">{label("homepageNote")}</span>
              <span className="block truncate text-[11px] leading-4 text-slate-500">
                {homepageNoteSelected ? homepageNoteTitle : label("chooseHomepage")}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${
                homepageNoteSelected
                  ? "border-[var(--brand-green-text)] bg-card text-[var(--brand-green-text)]"
                  : "border-slate-300 bg-card"
              }`}
            >
              {homepageNoteSelected ? <Check className="size-3 stroke-[2.5]" /> : null}
            </span>
          </button>
        </div>
        {homeUnavailable ? <p role="status" className="text-xs leading-5 text-slate-500">{label("homepageFallback")}</p> : null}
        {homeError ? (
          <div className="space-y-2">
            <p role="alert" className="text-xs leading-5 text-rose-600">{t("sharing.error")}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => { void selectedHome.refetch(); void homeSites.refetch(); }}
            >
              {t("sharing.retry")}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="h-px bg-slate-100" />

      {showSlug ? (
        <label className="block space-y-1.5">
          <span className="text-xs font-medium leading-5 text-slate-800">{label("slug")}</span>
          <Input
            value={slug}
            maxLength={SHARE_ADDRESS_MAX_LENGTH}
            aria-invalid={slugInvalid}
            className="h-9 font-mono text-xs"
            onChange={(event) => { setSlug(event.target.value); save.reset(); }}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
          <span className={slugInvalid ? "block text-xs leading-5 text-rose-600" : "block text-xs leading-5 text-slate-500"} role={slugInvalid ? "alert" : undefined}>
            {t(slugInvalid ? "sharing.customSlugInvalid" : "sharing.customSlugHint")}
          </span>
        </label>
      ) : null}

      <label className="block space-y-1.5">
        <span className="text-xs font-medium leading-5 text-slate-800">{label("logo")}</span>
        <Input
          type="url"
          value={settings.logoUrl ?? ""}
          placeholder="https://example.com/logo.png"
          className="h-9 text-xs"
          onChange={(event) => edit({ logoUrl: event.target.value || null })}
        />
      </label>

      <div className="space-y-1.5">
        <label htmlFor="notebook-site-order" className="block text-xs font-medium leading-5 text-slate-800">{label("sort")}</label>
        <Select value={settings.sortMode} onValueChange={(value) => edit({ sortMode: value as SiteSettings["sortMode"] })}>
          <SelectTrigger id="notebook-site-order" className="h-9 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="existing">{label("existingOrder")}</SelectItem>
            <SelectItem value="title">{label("titleAscending")}</SelectItem>
            <SelectItem value="title-desc">{label("titleDescending")}</SelectItem>
            <SelectItem value="updated-desc">{t("options.memoSort.updatedDesc")}</SelectItem>
            <SelectItem value="updated-asc">{t("options.memoSort.updatedAsc")}</SelectItem>
            <SelectItem value="created-desc">{t("options.memoSort.createdDesc")}</SelectItem>
            <SelectItem value="created-asc">{t("options.memoSort.createdAsc")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="h-px bg-slate-100" />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <label htmlFor="notebook-site-indexing" className="block text-xs font-medium leading-5 text-slate-800">
            {label("indexing")}
          </label>
          <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{label("indexingHint")}</p>
        </div>
        <Switch
          id="notebook-site-indexing"
          aria-label={label("indexing")}
          checked={!share.passwordProtected && settings.allowIndexing}
          disabled={share.passwordProtected}
          className="mt-0.5"
          onCheckedChange={(checked) => edit({ allowIndexing: checked })}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="notebook-site-footer" className="block text-xs font-medium leading-5 text-slate-800">
          {label("footer")}
        </label>
        <textarea
          id="notebook-site-footer"
          ref={footerRef}
          rows={3}
          value={settings.footerText}
          placeholder={label("footer")}
          className="block max-h-[320px] min-h-[82px] w-full resize-none overflow-y-hidden rounded-md border border-slate-200 bg-card px-3 py-2 text-[13px] leading-6 text-slate-800 outline-none transition-[border-color,box-shadow] focus-visible:border-slate-300 focus-visible:ring-2 focus-visible:ring-slate-900/20"
          onChange={(event) => edit({ footerText: event.target.value })}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs font-medium leading-5 text-slate-800">{label("headerLinks")}</legend>
        {settings.headerLinks.length > 0 ? (
          <div className="space-y-2">
            {settings.headerLinks.map((link, index) => (
              <div
                key={index}
                className="grid grid-cols-[minmax(0,1fr)_36px] gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_36px]"
              >
                <Input
                  aria-label={label("label")}
                  placeholder={label("label")}
                  value={link.label}
                  required
                  className="col-span-2 h-9 min-w-0 text-xs sm:col-span-1"
                  onChange={(event) => edit({
                    headerLinks: settings.headerLinks.map((item, i) => i === index ? { ...item, label: event.target.value } : item),
                  })}
                />
                <Input
                  aria-label={label("url")}
                  placeholder={label("url")}
                  type="url"
                  required
                  value={link.url}
                  className="h-9 min-w-0 text-xs"
                  onChange={(event) => edit({
                    headerLinks: settings.headerLinks.map((item, i) => i === index ? { ...item, url: event.target.value } : item),
                  })}
                />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-9 w-9 text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                      aria-label={label("remove")}
                      onClick={() => edit({ headerLinks: settings.headerLinks.filter((_, i) => i !== index) })}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{label("remove")}</TooltipContent>
                </Tooltip>
              </div>
            ))}
          </div>
        ) : null}
        <button
          type="button"
          className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-200 bg-transparent text-[13px] text-slate-600 transition-colors hover:border-[var(--brand-green-border)] hover:bg-[var(--brand-green-soft)] hover:text-[var(--brand-green-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
          onClick={() => edit({ headerLinks: [...settings.headerLinks, { label: "", url: "" }] })}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {label("addLink")}
        </button>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-3">
        <span className="min-w-0 flex-1 text-xs leading-5 text-slate-500">{label("saveHint")}</span>
        <Button
          type="submit"
          variant="brand"
          className="h-9 px-3.5 text-xs"
          disabled={save.isPending || slugInvalid}
        >
          {save.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
          {label("save")}
        </Button>
      </div>
      {save.isSuccess ? <p role="status" className="text-xs leading-5 text-[var(--brand-green-text)]">{label("saved")}</p> : null}
      {save.isError ? <p role="alert" className="text-xs leading-5 text-rose-600">{save.error.message}</p> : null}
    </form>
  );

  return (
    <Dialog open={choosingHome} onOpenChange={setChoosingHome}>
      {embedded ? (
        <div className="px-3.5 py-3.5">{form}</div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-card p-4 sm:p-5">{form}</div>
      )}
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{label("chooseHomepage")}</DialogTitle>
          <DialogDescription>{label("homepageHint")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          <NotebookSiteMemoBrowser
            notebookId={notebookId}
            token={share.token}
            selectedId={settings.homeMemoId}
            onSelect={(memo) => { edit({ homeMemoId: memo.id }); setChoosingHome(false); }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};
