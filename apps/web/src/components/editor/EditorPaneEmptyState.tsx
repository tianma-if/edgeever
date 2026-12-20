import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EmptyEditorHeader } from "./EditorPaneChrome";

type EditorPaneEmptyStateProps = {
  kind: "selection" | "loading" | "empty";
  selectionActionBar?: ReactNode;
};

export const EditorPaneEmptyState = ({ kind, selectionActionBar }: EditorPaneEmptyStateProps) => {
  const { t } = useTranslation();

  if (kind === "selection") {
    return (
      <div className="flex h-full min-w-0 flex-col bg-transparent">
        {selectionActionBar}
      </div>
    );
  }

  if (kind === "loading") {
    return (
      <div className="flex h-full min-w-0 flex-col bg-transparent">
        <EmptyEditorHeader />
        {selectionActionBar}
        <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-slate-500">{t("editor.loading")}</div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col bg-transparent">
      <EmptyEditorHeader />
      {selectionActionBar}
      <div className="flex min-h-0 flex-1 items-center justify-center px-8 text-center">
        <div>
          <Sparkles className="mx-auto mb-3 h-8 w-8 text-slate-300 animate-pulse" />
          <div className="text-sm font-medium text-slate-400">{t("editor.emptySelection")}</div>
        </div>
      </div>
    </div>
  );
};
