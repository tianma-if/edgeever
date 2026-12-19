import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronsDownUp, ChevronsUpDown, Clock3, FileText, LoaderCircle, LockKeyhole } from "lucide-react";
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { cn } from "@/lib/utils";
import { ApiRequestError, api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { withEnvironmentTitlePrefix } from "@/lib/environment-title";
import { hasCollapsibleCodeBlock, resolvePublicShareBody } from "@/lib/public-share-body";
import { AllCodeBlocksCollapseContext, type AllCodeBlocksCollapse } from "@/lib/all-code-blocks-collapse";
import { CodeCollapseMinLinesContext } from "@/lib/code-collapse-min-lines";
import { sanitizeAndScopeCss } from "@/lib/css-sandbox";
import {
  noteProseCssVariables,
  parsePublishedNoteBodyFont,
  resolveNoteProse,
  type PublicMemoShare,
  type ShareBodyAccess,
  getMemoDisplayTitle,
} from "@edgeever/shared";
import { publicShareMarkdown } from "@edgeever/shared/public-share-markdown";
import { resolveSupportedLocale } from "@edgeever/shared/i18n/locales";
import { applyEditorBodyFontPreference } from "@/lib/editor-body-font";
import { useRecordPublicShareView } from "@/hooks/useRecordPublicShareView";
import { NotebookSiteArticleTools } from "./NotebookSiteArticleTools";
import { PublicArticleOutline } from "./PublicArticleOutline";
import { NotebookSiteSearchContext } from "./NotebookSiteSearch";
import { ReadOnlyNoteBody } from "./ReadOnlyNoteBody";
import { WideContentToggle } from "./WideContentToggle";

export const isSharePasswordError = (error: unknown, code: string) =>
  error instanceof ApiRequestError && error.code === code;

export const PublicSharePasswordForm = ({
  token,
  onUnlocked,
  unlock,
}: {
  token: string;
  unlock?: (password: string) => Promise<unknown>;
  onUnlocked: () => Promise<unknown>;
}) => {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");
  const unlockMutation = useMutation({
    mutationFn: () => unlock ? unlock(password) : api.unlockPublicMemoShare(token, password),
    onSuccess: () => onUnlocked(),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!password.trim() || unlockMutation.isPending) return;
    unlockMutation.mutate();
  };
  // A link that expired while the form was open shows the expiry page instead.
  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;
  useEffect(() => {
    if (isSharePasswordError(unlockMutation.error, "share_expired")) void onUnlockedRef.current();
  }, [unlockMutation.error]);
  const errorKey = isSharePasswordError(unlockMutation.error, "share_unlock_rate_limited")
    ? "sharing.passwordRateLimited"
    : unlockMutation.error && !isSharePasswordError(unlockMutation.error, "share_expired")
      ? "sharing.passwordInvalid"
      : null;

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-5">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-card p-8 shadow-sm">
        <LockKeyhole className="mx-auto h-9 w-9 text-slate-700" />
        <h1 className="mt-4 text-center text-xl font-semibold text-slate-900">{t("sharing.passwordRequiredTitle")}</h1>
        <form className="mt-6 space-y-3" onSubmit={submit}>
          <Input
            type="password"
            value={password}
            autoComplete="off"
            autoFocus
            aria-label={t("sharing.passwordLabel")}
            onChange={(event) => setPassword(event.target.value)}
          />
          <Button className="w-full" variant="solid" type="submit" disabled={!password.trim() || unlockMutation.isPending}>
            {unlockMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
            {t("sharing.passwordSubmit")}
          </Button>
          {errorKey ? <p className="text-sm text-rose-600" role="alert">{t(errorKey)}</p> : null}
        </form>
      </section>
    </main>
  );
};

export const PublicSharePage = ({ rawContent = false }: { rawContent?: boolean } = {}) => {
  const { t } = useTranslation();
  const { token: routeToken = "" } = useParams();
  // `.md` and `/raw` are raw-content aliases. Neither suffix is part of the share token.
  const markdownSuffix = routeToken.endsWith(".md");
  const token = markdownSuffix ? routeToken.slice(0, -3) : routeToken;
  const showRawContent = rawContent || markdownSuffix;
  const shareQuery = useQuery({
    queryKey: ["public-share", token],
    queryFn: () => api.getPublicMemoShare(token),
    enabled: Boolean(token),
    retry: false,
  });
  const share = shareQuery.data?.share;
  useRecordPublicShareView("note", token, Boolean(share?.trackViews));
  const passwordRequired = isSharePasswordError(shareQuery.error, "share_password_required");
  const expired = isSharePasswordError(shareQuery.error, "share_expired");

  useEffect(() => {
    const previousTitle = document.title;
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex,nofollow,noarchive";
    document.head.appendChild(robots);
    if (share) {
      document.title = withEnvironmentTitlePrefix(
        `${getMemoDisplayTitle(share.title, t("common.untitledMemo"))} · EdgeEver`,
        { development: import.meta.env.DEV, profile: __EDGEEVER_DEVELOPMENT_PROFILE__ },
      );
    } else if (passwordRequired) {
      document.title = withEnvironmentTitlePrefix(t("sharing.passwordRequiredTitle"), {
        development: import.meta.env.DEV,
        profile: __EDGEEVER_DEVELOPMENT_PROFILE__,
      });
    }
    return () => {
      document.title = previousTitle;
      robots.remove();
    };
  }, [passwordRequired, share, t]);

  if (shareQuery.isLoading) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-slate-50 text-slate-500">
        <LoaderCircle className="h-6 w-6 animate-spin" aria-label={t("sharing.publicLoading")} />
      </main>
    );
  }

  if (passwordRequired) {
    return <PublicSharePasswordForm token={token} onUnlocked={() => shareQuery.refetch()} />;
  }

  if (!share) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-5">
        <section className="max-w-md rounded-2xl border border-slate-200 bg-card p-8 text-center shadow-sm">
          {expired ? <Clock3 className="mx-auto h-9 w-9 text-slate-400" /> : <FileText className="mx-auto h-9 w-9 text-slate-400" />}
          <h1 className="mt-4 text-xl font-semibold text-slate-900">{t(expired ? "sharing.publicExpired" : "sharing.publicUnavailable")}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">{t(expired ? "sharing.publicExpiredHint" : "sharing.publicUnavailableHint")}</p>
        </section>
      </main>
    );
  }

  if (showRawContent) {
    return (
      <main className="min-h-[100dvh] bg-white">
        <pre className="m-2 whitespace-pre-wrap break-words font-mono text-sm leading-6 text-slate-900">{publicShareMarkdown(share.title, share.contentMarkdown)}</pre>
      </main>
    );
  }

  return <main data-public-share-scroll className="bg-slate-50"><PublicShareArticle share={share} token={token} /></main>;
};

export const PublicShareArticle = ({
  share,
  token,
  access,
  layout = "standalone",
}: {
  share: PublicMemoShare;
  token: string;
  access?: ShareBodyAccess;
  layout?: "standalone" | "site";
}) => {
  const { t, i18n } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [wideContent, setWideContent] = useState(false);
  // A fresh object per press: blocks must re-apply even when the value repeats,
  // because a reader can expand one block by hand in between.
  const [allCodeCollapse, setAllCodeCollapse] = useState<AllCodeBlocksCollapse | null>(null);
  const allCodeCollapsed = allCodeCollapse?.collapsed ?? false;
  const [outlineAvailable, setOutlineAvailable] = useState(false);
  const openSearch = useContext(NotebookSiteSearchContext);
  const publishedBodyFont = parsePublishedNoteBodyFont(share.bodyFont);
  const showUpdatedAt = layout === "site" || share.showUpdatedAt !== false;
  const showBranding = layout === "standalone" && share.showBranding !== false;

  useEffect(() => {
    if (publishedBodyFont === undefined) return undefined;
    if (!publishedBodyFont) {
      applyEditorBodyFontPreference({ choice: "system", customFamily: "" });
    } else {
      applyEditorBodyFontPreference({
        choice: publishedBodyFont,
        customFamily: "",
      });
    }
    return () => {
      applyEditorBodyFontPreference();
    };
  }, [publishedBodyFont]);

  const prose = resolveNoteProse(share.prose);
  const body = useMemo(() => resolvePublicShareBody(share, token, access), [share, token, access]);
  const hasCollapsibleCode = useMemo(
    () => body.type === "rich-text" && hasCollapsibleCodeBlock(body.content, prose.codeCollapseMinLines),
    [body, prose.codeCollapseMinLines],
  );
  return (
    <div
      ref={containerRef}
      className={cn(
        "edgeever-public-share relative",
        layout === "site"
          ? "py-6 sm:py-8 xl:pr-56"
          : cn("px-4 py-6 sm:px-8 sm:py-10", outlineAvailable && "xl:pr-56"),
      )}
    >
      <article
        data-wide-content={wideContent || undefined}
        className={cn(
          "mx-auto max-w-4xl overflow-hidden motion-safe:transition-[max-width]",
          layout === "standalone" &&
            "rounded-2xl border border-slate-200 bg-card shadow-sm",
          wideContent && "max-w-full print:max-w-4xl",
        )}
      >
        <header
          className={cn(
            "px-5 sm:px-10",
            layout === "site"
              ? "flex flex-col pb-5"
              : "border-b border-slate-200 py-6 sm:py-8",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 break-words text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
              {getMemoDisplayTitle(share.title, t("common.untitledMemo"))}
            </h1>
            <div className="flex shrink-0 items-center gap-1 print:hidden">
              {hasCollapsibleCode ? (
                <TooltipProvider delayDuration={0} skipDelayDuration={0}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant={allCodeCollapsed ? "solid" : "ghost"}
                        size="icon"
                        aria-label={t(allCodeCollapsed ? "sharing.expandAllCode" : "sharing.collapseAllCode")}
                        aria-pressed={allCodeCollapsed}
                        onClick={() => setAllCodeCollapse({ collapsed: !allCodeCollapsed })}
                      >
                        {allCodeCollapsed
                          ? <ChevronsUpDown className="size-4" aria-hidden="true" />
                          : <ChevronsDownUp className="size-4" aria-hidden="true" />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      {t(allCodeCollapsed ? "sharing.expandAllCode" : "sharing.collapseAllCode")}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : null}
              <WideContentToggle
                wideContent={wideContent}
                onToggle={() => setWideContent(current => !current)}
              />
            </div>
          </div>
          {showUpdatedAt ? (
            <div
              className={cn(
                "mt-4 flex items-center gap-1.5 text-xs text-slate-500",
                layout === "site" && "order-2",
              )}
            >
              <Clock3 className="h-4 w-4" />
              <time dateTime={share.updatedAt}>
                {t("sharing.publicUpdated", {
                  time: new Intl.DateTimeFormat(
                    i18n.resolvedLanguage || i18n.language,
                    { dateStyle: "medium", timeStyle: "short" },
                  ).format(new Date(share.updatedAt)),
                })}
              </time>
            </div>
          ) : null}
          {share.tags.length > 0 ? (
            <div
              className={cn(
                "mt-4 flex flex-wrap gap-2",
                layout === "site" && "order-3",
              )}
            >
              {share.tags.map((tag) => layout === "site" ? (
                <button type="button"
                  key={tag}
                  onClick={() => openSearch(tag)}
                  className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600"
                >
                  #{tag}
                </button>
              ) : <span key={tag} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">#{tag}</span>)}
            </div>
          ) : null}
        </header>
        <div
          className={cn(
            "edgeever-editor",
            layout === "site" ? "py-4 sm:py-5" : "px-1 py-4 sm:px-4 sm:py-7",
          )}
          data-editor-theme="default"
          data-note-palette={prose.palette}
          data-code-collapse-style={prose.codeCollapseStyle}
          style={noteProseCssVariables(prose) as CSSProperties}
        >
          {prose.customCss ? (
            <style
              dangerouslySetInnerHTML={{
                __html: sanitizeAndScopeCss(prose.customCss),
              }}
            />
          ) : null}
          <AllCodeBlocksCollapseContext.Provider value={allCodeCollapse}>
            <CodeCollapseMinLinesContext.Provider value={prose.codeCollapseMinLines}>
              <ReadOnlyNoteBody
                locale={resolveSupportedLocale(i18n.resolvedLanguage || i18n.language)}
                body={body}
                site={layout === "site"}
                resourceBasePath={access?.resourceBasePath ?? `/api/public/shares/${encodeURIComponent(token)}/resources`}
              />
            </CodeCollapseMinLinesContext.Provider>
          </AllCodeBlocksCollapseContext.Provider>
        </div>
        {showBranding ? (
          <footer className="px-5 pb-6 pt-2 text-center text-xs text-slate-500 sm:px-10 sm:pb-8">
            <a
              href="https://edgeever.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-sm transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              {t("sharing.publishedWith")}
            </a>
            <span aria-hidden="true"> · </span>
            <span>{t("sharing.independentHostingNotice")}</span>
          </footer>
        ) : null}
      </article>
      <PublicArticleOutline containerRef={containerRef} onAvailableChange={setOutlineAvailable} />
      {layout === "site" && <NotebookSiteArticleTools containerRef={containerRef} token={token} memoUrls={access?.memoUrls ?? {}} />}
    </div>
  );
};
