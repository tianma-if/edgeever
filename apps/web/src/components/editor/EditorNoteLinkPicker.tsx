import { AlertCircle, Link2, Loader2, X } from "lucide-react";
import { getMemoDisplayTitleWithCreatedAt } from "@edgeever/shared";
import { useTranslation } from "react-i18next";
import type { MemoSummary } from "@edgeever/shared";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

export const EditorNoteLinkPicker = ({
  query,
  isLoading,
  memos,
  currentMemoId,
  validatingMemoId = null,
  errorMessage = null,
  onQueryChange,
  onClose,
  onInsert,
}: {
  query: string;
  isLoading: boolean;
  memos: MemoSummary[];
  currentMemoId: string;
  validatingMemoId?: string | null;
  errorMessage?: string | null;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  onInsert: (memo: MemoSummary) => void;
}) => {
  const { t, i18n } = useTranslation();
  const candidates = memos.filter((candidate) => candidate.id !== currentMemoId && !candidate.isDeleted);

  return (
    <div
      className="absolute left-3 right-3 top-14 z-30 h-[min(22rem,calc(100%-4rem))] max-w-xl rounded-lg border border-slate-200 bg-card shadow-xl sm:left-5 sm:right-auto sm:w-[28rem]"
      role="dialog"
      aria-label={t("noteLinkPicker.title")}
    >
      <Command shouldFilter={false}>
        <div className="flex items-center justify-between border-b border-slate-100 pr-2">
          <CommandInput
            autoFocus
            value={query}
            placeholder={t("noteLinkPicker.searchPlaceholder")}
            onValueChange={onQueryChange}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
            }}
          />
          <button
            type="button"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label={t("noteLinkPicker.close")}
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 border-b border-amber-200/80 bg-amber-50/90 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 leading-snug">{errorMessage}</span>
          </div>
        ) : null}
        <CommandList>
          {isLoading ? (
            <div className="p-6 text-center text-sm text-slate-500">{t("noteLinkPicker.loading")}</div>
          ) : (
            <>
              <CommandEmpty>{t("noteLinkPicker.empty")}</CommandEmpty>
              <CommandGroup>
                {candidates.map((candidate) => {
                  const isValidating = validatingMemoId === candidate.id;
                  return (
                    <CommandItem
                      key={candidate.id}
                      value={candidate.id}
                      disabled={Boolean(validatingMemoId)}
                      onSelect={() => {
                        if (!validatingMemoId) onInsert(candidate);
                      }}
                    >
                      {isValidating ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-500" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{getMemoDisplayTitleWithCreatedAt(candidate.title, candidate.createdAt, t("common.untitledMemo"), i18n.resolvedLanguage ?? i18n.language)}</span>
                      <span className="max-w-40 truncate text-xs text-slate-400">
                        {isValidating ? t("noteLinkPicker.validating") : candidate.excerpt}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </div>
  );
};
