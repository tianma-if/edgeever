import { useState, type FormEvent } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { BOOKMARK_CATEGORY_KEYS, type BookmarkCategoryKey } from "../bookmark";
import { BOOKMARK_SCHEMA_PACKS, resolveBookmarkSchemaLocale } from "../bookmark-table-schema";
import { type SavedBookmarkTableRow } from "../bookmark-table-sync";
import { normalizeInstanceUrl } from "../extension";
import { t } from "../i18n";
import { Button, Input, Status, type Feedback } from "./primitives";

export function BookmarkRowEditor({ row }: { row: SavedBookmarkTableRow }) {
  const schemaLocale = resolveBookmarkSchemaLocale();
  const pack = BOOKMARK_SCHEMA_PACKS[schemaLocale];
  const [savedCategory, setSavedCategory] = useState<BookmarkCategoryKey>(row.categoryKey);
  const [savedSummary, setSavedSummary] = useState(row.summary);
  const [categoryKey, setCategoryKey] = useState<BookmarkCategoryKey>(row.categoryKey);
  const [summary, setSummary] = useState(row.summary);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ message: "" });

  const tableUrl = `${normalizeInstanceUrl(row.instanceUrl)}/?memo=${encodeURIComponent(row.tableMemoId)}`;
  const unchanged = categoryKey === savedCategory && summary.trim() === savedSummary.trim();

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || unchanged) return;
    setBusy(true);
    setFeedback({ message: "" });
    try {
      const response = await chrome.runtime.sendMessage({
        type: "updateBookmarkTableRow",
        tableMemoId: row.tableMemoId,
        recordId: row.recordId,
        categoryKey,
        summary: summary.trim(),
      });
      if (!response?.ok) {
        throw new Error(response?.message || t("saveFailed"));
      }
      setSavedCategory(categoryKey);
      setSavedSummary(summary.trim());
      setFeedback({ message: t("clipUpdated"), kind: "success" });
    } catch (error) {
      setFeedback({
        message: error instanceof Error ? error.message : t("saveFailed"),
        kind: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="px-3.5 py-3">
      <fieldset disabled={busy} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2.5">
        <label htmlFor="bookmark-row-category" className="text-xs font-medium text-muted-foreground">
          {t("bookmarkRowCategory")}
        </label>
        <div className="relative min-w-0">
          <select
            id="bookmark-row-category"
            className="h-8 w-full appearance-none rounded-md border border-border bg-card ps-2.5 pe-7 text-[13px] text-foreground transition-colors focus:border-ring/60 focus:outline-none"
            value={categoryKey}
            onChange={event => setCategoryKey(event.target.value as BookmarkCategoryKey)}
          >
            {BOOKMARK_CATEGORY_KEYS.map((key) => (
              <option key={key} value={key}>
                {pack.categories[key]}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-2 top-2.5 size-3.5 text-muted-foreground" />
        </div>

        <label htmlFor="bookmark-row-summary" className="text-xs font-medium text-muted-foreground">
          {t("bookmarkRowSummary")}
        </label>
        <Input
          id="bookmark-row-summary"
          className="h-8 border-border px-2.5 text-[13px] text-foreground"
          value={summary}
          maxLength={240}
          placeholder={t("bookmarkRowSummaryPlaceholder")}
          onChange={event => setSummary(event.target.value)}
        />

        {row.aiExhausted && row.aiUpgradeUrl && (
          <div className="col-span-2 rounded-md border border-border bg-muted/50 px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
            <span>{t("bookmarkAiExhaustedInline")} </span>
            <a
              href={row.aiUpgradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-2"
            >
              {t("bookmarkGetAiCredits")}
            </a>
          </div>
        )}

        <div className="col-span-2 flex items-center justify-between gap-2 pt-0.5">
          <a
            id="open-bookmark-table-link"
            href={tableUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition hover:text-foreground"
          >
            <span>{t("openBookmarkTable")}</span>
            <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
          </a>
          <div className="flex items-center gap-2">
            <Status id="bookmark-row-status" {...feedback} busy={busy} className="mt-0" />
            <Button
              type="submit"
              size="sm"
              className="h-8 rounded-md border-primary bg-primary px-3.5 text-xs text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground disabled:border-transparent disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
              disabled={busy || unchanged}
            >
              {t("applyClipChanges")}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
