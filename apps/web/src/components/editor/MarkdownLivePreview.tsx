import { useDeferredValue, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { safeMarkdownPreview } from "@/lib/safe-markdown-preview";

export const MarkdownLivePreview = ({ source }: { source: string }) => {
  const { t } = useTranslation();
  // Defer parsing the draft so the source editor can commit keystrokes first.
  const draft = useDeferredValue(source);
  const html = useMemo(() => ({ __html: safeMarkdownPreview(draft) }), [draft]);

  return (
    <aside
      aria-label={t("editor.markdownLivePreview")}
      className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain border-l border-[var(--workspace-divider)] px-7 pt-4 pb-16"
      onClick={(event) => {
        // Following a draft link would navigate away from the editor.
        if (event.target instanceof Element && event.target.closest("a")) event.preventDefault();
      }}
    >
      <div className="markdown-content max-w-none" dangerouslySetInnerHTML={html} />
    </aside>
  );
};
