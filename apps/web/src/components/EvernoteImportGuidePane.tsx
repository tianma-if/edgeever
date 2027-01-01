import { useMemo } from "react";
import { ChevronLeft, HelpCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  WORKSPACE_PAGE_BACK_BUTTON_CLASSNAME,
  WORKSPACE_PAGE_HEADER_DESKTOP_CLASSNAME,
  WORKSPACE_PAGE_TITLE_CLASSNAME,
} from "@/lib/workspace-ui";
import { marked } from "marked";
import migrationGuideMarkdown from "../../../../docs/note-migration-guide.md?raw";
import migrationGuideEnglishMarkdown from "../../../../docs/note-migration-guide.en-US.md?raw";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";

export const EvernoteImportGuidePane = ({ onClose, onOpenExecutionCenter }: { onClose: () => void; onOpenExecutionCenter?: () => void }) => {
  const { i18n, t } = useTranslation();
  const markdown = prefersChineseContent(i18n.resolvedLanguage) ? migrationGuideMarkdown : migrationGuideEnglishMarkdown;
  const htmlContent = useMemo(() => marked.parse(markdown) as string, [markdown]);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-x-hidden bg-workspace-canvas">
      <header data-mac-window-header="page" className={`flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-end justify-between gap-2 border-b border-slate-200 bg-card px-4 pb-3 pt-[env(safe-area-inset-top)] ${WORKSPACE_PAGE_HEADER_DESKTOP_CLASSNAME}`}>
        <div className="flex min-w-0 items-center gap-3 lg:gap-2">
          <Button
            size="icon"
            variant="ghost"
            title={t("common.back")}
            aria-label={t("common.back")}
            onClick={onClose}
            className={WORKSPACE_PAGE_BACK_BUTTON_CLASSNAME}
          >
            <ChevronLeft className="h-5 w-5 text-slate-500 lg:h-4 lg:w-4" />
          </Button>
          <div className="min-w-0 lg:flex lg:items-center lg:gap-2.5">
            <h1 className={`flex shrink-0 items-center gap-2 ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}>
              <HelpCircle className="h-4 w-4 shrink-0 text-slate-900" />
              {t("evernoteGuide.title")}
            </h1>
            <p className="mt-0.5 truncate text-xs font-medium text-slate-400 lg:mt-0">
              {t("evernoteGuide.subtitle")}
            </p>
          </div>
        </div>
        {onOpenExecutionCenter ? <ExecutionCenterButton onClick={onOpenExecutionCenter} /> : null}
      </header>

      <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 lg:px-6 lg:py-6">
        <article className="mx-auto w-full min-w-0 max-w-4xl rounded-lg border border-slate-200 bg-card p-6 shadow-sm sm:p-8">
          <div
            className="markdown-content max-w-none"
            dangerouslySetInnerHTML={{ __html: htmlContent }}
          />
        </article>
      </main>
    </div>
  );
};
