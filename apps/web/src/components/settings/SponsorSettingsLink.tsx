import { Coffee, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import { cn } from "@/lib/utils";
import { SETTINGS_ITEM_TITLE_CLASSNAME } from "./settings-ui";

export const SPONSOR_URL_EN = "https://github.com/tianma-if/edgeever/blob/main/docs/sponsor.md";
export const SPONSOR_URL_ZH = "https://github.com/tianma-if/edgeever/blob/main/docs/sponsor.zh-CN.md";

export const getSponsorUrl = (language?: string | null) =>
  prefersChineseContent(language) ? SPONSOR_URL_ZH : SPONSOR_URL_EN;

export const SponsorSettingsLink = ({ className }: { className?: string }) => {
  const { t, i18n } = useTranslation();
  const href = getSponsorUrl(i18n.resolvedLanguage ?? i18n.language);

  return (
    <a
      className={cn(
        "flex min-h-14 lg:min-h-16 w-full items-center justify-between gap-3 px-4 py-2.5 lg:py-3 text-left transition-colors hover:bg-slate-200/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20",
        className,
      )}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 lg:h-4 lg:w-4 lg:rounded-none lg:bg-transparent">
          <Coffee className="h-4 w-4 text-slate-500" />
        </span>
        <span className={cn("truncate", SETTINGS_ITEM_TITLE_CLASSNAME)}>
          {t("sponsor.title")}
        </span>
      </span>
      <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
    </a>
  );
};
