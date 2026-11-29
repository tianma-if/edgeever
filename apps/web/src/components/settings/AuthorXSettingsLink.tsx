import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AUTHOR_X_HANDLE, AUTHOR_X_URL, XMark } from "@/components/AuthorXLink";
import { cn } from "@/lib/utils";
import { SETTINGS_ITEM_TITLE_CLASSNAME } from "./settings-ui";

export const AuthorXSettingsLink = ({ className }: { className?: string }) => {
  const { t } = useTranslation();

  return (
    <a
      className={cn(
        "flex min-h-14 lg:min-h-16 w-full items-center justify-between gap-3 px-4 py-2.5 lg:py-3 text-left transition-colors hover:bg-slate-200/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20",
        className,
      )}
      href={AUTHOR_X_URL}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 lg:h-4 lg:w-4 lg:rounded-none lg:bg-transparent">
          <XMark className="h-3.5 w-3.5 text-slate-500" />
        </span>
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn("truncate", SETTINGS_ITEM_TITLE_CLASSNAME)}>
            {t("authorX.title")}
          </span>
          <span className="truncate text-xs text-slate-400">
            {AUTHOR_X_HANDLE}
          </span>
        </span>
      </span>
      <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
    </a>
  );
};
