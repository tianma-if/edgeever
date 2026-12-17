import { ExternalLink, Star, X } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { GitHubMark } from "@/components/GitHubRepositoryLink";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  countUserMemos,
  GITHUB_REPOSITORY_URL,
  markGitHubStarPromptDismissed,
  type MemoCountNotebook,
  readGitHubStarPromptDismissed,
  shouldShowGitHubStarMilestonePrompt,
  subscribeGitHubStarPromptDismissed,
} from "@/lib/github-star-prompt";

const getDismissedSnapshot = () => readGitHubStarPromptDismissed();
const getServerDismissedSnapshot = () => true;

export const SidebarStarMilestoneCard = ({
  notebooks,
  isLoading,
  demoMode,
  collapsed,
}: {
  notebooks: ReadonlyArray<MemoCountNotebook>;
  isLoading: boolean;
  demoMode: boolean;
  collapsed: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const dismissed = useSyncExternalStore(
    subscribeGitHubStarPromptDismissed,
    getDismissedSnapshot,
    getServerDismissedSnapshot,
  );
  const userMemoCount = useMemo(() => countUserMemos(notebooks), [notebooks]);

  if (
    !shouldShowGitHubStarMilestonePrompt({
      demoMode,
      isLoading,
      collapsed,
      dismissed,
      userMemoCount,
    })
  ) {
    return null;
  }

  const formattedCount = userMemoCount.toLocaleString(i18n.resolvedLanguage ?? i18n.language ?? undefined);

  return (
    <div className="shrink-0 px-3 pb-2" data-github-star-milestone>
      <div className="relative rounded-xl border border-slate-200/90 bg-card/85 p-3 shadow-[0_1px_2px_rgb(15_23_42/0.04)]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Star className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
            <p className="truncate text-xs font-medium leading-4 text-slate-800">
              {t("githubStar.milestoneTitle", { count: formattedCount })}
            </p>
          </div>
          <TooltipProvider delayDuration={0} skipDelayDuration={0}>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => markGitHubStarPromptDismissed()}
                  aria-label={t("githubStar.milestoneDismiss")}
                  className="-mr-1 -mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-workspace-hover hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">{t("githubStar.milestoneDismiss")}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <p className="mt-1 text-[11px] leading-4 text-slate-500">
          {t("githubStar.milestoneDescription")}
        </p>
        <div className="mt-2.5">
          <a
            href={GITHUB_REPOSITORY_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => markGitHubStarPromptDismissed()}
            className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100/80 px-2.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-200/70 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
          >
            <GitHubMark className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("githubStar.milestoneAction")}</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
};
