import { useMemo, useState, useSyncExternalStore } from "react";
import { AlertCircle, Check, ChevronDown, ChevronRight, Copy, Info, ScrollText, Trash2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PluginLogLevel } from "@edgeever/plugin-api";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  formatPluginLogEntryAsText,
  formatPluginLogsAsText,
  type PluginLogEntry,
  type PluginLogErrorDetail,
} from "@/lib/plugins/plugin-log-store";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import { cn } from "@/lib/utils";

type LogLevelFilter = "all" | PluginLogLevel;

const levelBadgeClassName: Record<PluginLogLevel, string> = {
  error: "bg-rose-50 text-rose-700 border-rose-200",
  warn: "bg-amber-50 text-amber-700 border-amber-200",
  info: "bg-slate-100 text-slate-700 border-slate-200",
  debug: "bg-slate-50 text-slate-500 border-slate-200",
};

const renderErrorChain = (error: PluginLogErrorDetail, depth = 0): string => {
  const lines = [`${error.name}${error.code ? ` [${error.code}]` : ""}: ${error.message}`];
  if (error.stack) {
    lines.push("", error.stack);
  }
  if (error.cause) {
    lines.push("");
    if (typeof error.cause === "string") {
      lines.push(`Caused by: ${error.cause}`);
    } else if (depth < 3) {
      lines.push(`Caused by: ${renderErrorChain(error.cause, depth + 1)}`);
    }
  }
  return lines.join("\n");
};

const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
};

const LogEntryCard = ({
  entry,
  defaultExpanded,
  locale,
}: {
  entry: PluginLogEntry;
  defaultExpanded: boolean;
  locale: string;
}) => {
  const { t } = useTranslation();
  const hasDetails = Boolean(entry.error || entry.data);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [copied, setCopied] = useState(false);

  const formattedTime = useMemo(() => {
    const date = new Date(entry.timestamp);
    if (Number.isNaN(date.getTime())) return entry.timestamp;
    return date.toLocaleTimeString(locale, {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }, [entry.timestamp, locale]);

  const formattedFullDate = useMemo(() => {
    const date = new Date(entry.timestamp);
    return Number.isNaN(date.getTime()) ? entry.timestamp : date.toLocaleString(locale);
  }, [entry.timestamp, locale]);

  const handleCopyEntry = async () => {
    const ok = await copyTextToClipboard(formatPluginLogEntryAsText(entry));
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <article
      className={cn(
        "rounded-lg border p-3 transition-colors",
        entry.level === "error"
          ? "border-rose-200/80 bg-rose-50/30"
          : entry.level === "warn"
            ? "border-amber-200/80 bg-amber-50/25"
            : "border-slate-200 bg-card",
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
            levelBadgeClassName[entry.level],
          )}
        >
          {entry.level === "error" ? (
            <AlertCircle className="h-3 w-3" aria-hidden="true" />
          ) : entry.level === "warn" ? (
            <TriangleAlert className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Info className="h-3 w-3" aria-hidden="true" />
          )}
          {t(`plugins.logs.levels.${entry.level}`)}
        </span>
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
          {t(`plugins.logs.source.${entry.source}`)}
        </span>
        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              <time
                dateTime={entry.timestamp}
                tabIndex={0}
                className="shrink-0 rounded font-mono text-[11px] tabular-nums text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40"
              >
                {formattedTime}
              </time>
            </TooltipTrigger>
            <TooltipContent>{formattedFullDate}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <p className="min-w-0 flex-1 break-words text-xs leading-5 text-slate-800">{entry.message}</p>
        <div className="flex shrink-0 items-center gap-1">
          {hasDetails ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={expanded}
              className="h-6 gap-1 px-1.5 text-[11px] text-slate-600"
              onClick={() => setExpanded((current) => !current)}
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{expanded ? t("plugins.logs.hideDetails") : t("plugins.logs.showDetails")}</span>
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 gap-1 px-1.5 text-[11px] text-slate-500"
            onClick={() => void handleCopyEntry()}
          >
            {copied ? (
              <Check className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{copied ? t("plugins.logs.copied") : t("plugins.logs.copyEntry")}</span>
          </Button>
        </div>
      </div>

      {hasDetails && expanded ? (
        <div className="mt-2.5 grid gap-2">
          {entry.error ? (
            <div className="rounded-md border border-rose-200/80 bg-card p-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-rose-700">
                <span>{entry.error.name}</span>
                {entry.error.code ? (
                  <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-700">
                    {entry.error.code}
                  </span>
                ) : null}
              </div>
              <pre className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-slate-700">
                {renderErrorChain(entry.error)}
              </pre>
            </div>
          ) : null}
          {entry.data ? (
            <div className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5">
              <div className="text-[11px] font-medium text-slate-500">{t("plugins.logs.detailData")}</div>
              <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-slate-700">
                {entry.data}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
};

export const PluginLogsSection = ({
  host,
  pluginId,
  pluginName,
}: {
  host: EdgeEverPluginHost;
  pluginId: string;
  pluginName: string;
}) => {
  const { t, i18n } = useTranslation();
  const entries = useSyncExternalStore(
    host.subscribeLogs,
    () => host.getPluginLogs(pluginId),
    () => host.getPluginLogs(pluginId),
  );
  const [filter, setFilter] = useState<LogLevelFilter>("all");
  const [copiedAll, setCopiedAll] = useState(false);

  const locale = i18n.resolvedLanguage ?? i18n.language;
  const counts = useMemo(() => {
    const result = { all: entries.length, error: 0, warn: 0, info: 0, debug: 0 };
    for (const entry of entries) result[entry.level] += 1;
    return result;
  }, [entries]);

  const orderedEntries = useMemo(() => {
    const filtered = filter === "all" ? entries : entries.filter((entry) => entry.level === filter);
    return filtered.slice().reverse();
  }, [entries, filter]);

  const latestErrorId = useMemo(
    () => orderedEntries.find((entry) => entry.level === "error" && (entry.error || entry.data))?.id ?? null,
    [orderedEntries],
  );

  const handleCopyAll = async () => {
    if (orderedEntries.length === 0) return;
    const text = formatPluginLogsAsText(orderedEntries.slice().reverse(), `${pluginName} (${pluginId})`);
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedAll(true);
    window.setTimeout(() => setCopiedAll(false), 1800);
  };

  const filterButtons: Array<{ value: LogLevelFilter; label: string; count: number }> = [
    { value: "all", label: t("plugins.logs.filterAll"), count: counts.all },
    { value: "error", label: t("plugins.logs.levels.error"), count: counts.error },
    { value: "warn", label: t("plugins.logs.levels.warn"), count: counts.warn },
    { value: "info", label: t("plugins.logs.levels.info"), count: counts.info },
    { value: "debug", label: t("plugins.logs.levels.debug"), count: counts.debug },
  ];

  return (
    <section className="grid gap-3.5" aria-label={t("plugins.logs.title")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("plugins.logs.filterLabel")}>
          {filterButtons.map((item) => (
            <Button
              key={item.value}
              type="button"
              size="sm"
              variant={filter === item.value ? "soft" : "ghost"}
              className="h-7 gap-1.5 px-2.5 text-xs"
              onClick={() => setFilter(item.value)}
            >
              <span>{item.label}</span>
              {item.count > 0 ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none",
                    item.value === "error"
                      ? "bg-rose-100 text-rose-700"
                      : "bg-slate-200/80 text-slate-600",
                  )}
                >
                  {item.count}
                </span>
              ) : null}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 px-2.5 text-xs"
            disabled={orderedEntries.length === 0}
            onClick={() => void handleCopyAll()}
          >
            {copiedAll ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedAll ? t("plugins.logs.copied") : t("plugins.logs.copyAll")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 px-2.5 text-xs text-slate-600"
            disabled={entries.length === 0}
            onClick={() => void host.clearPluginLogs(pluginId)}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("plugins.logs.clear")}</span>
          </Button>
        </div>
      </div>

      <p className="text-xs leading-5 text-slate-500">{t("plugins.logs.description")}</p>

      {orderedEntries.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs leading-5 text-slate-500">
          <ScrollText className="h-5 w-5 text-slate-400" aria-hidden="true" />
          <p>{entries.length === 0 ? t("plugins.logs.empty") : t("plugins.logs.emptyFiltered")}</p>
        </div>
      ) : (
        <div className="grid gap-2">
          {orderedEntries.map((entry) => (
            <LogEntryCard
              key={entry.id}
              entry={entry}
              defaultExpanded={entry.id === latestErrorId}
              locale={locale}
            />
          ))}
        </div>
      )}
    </section>
  );
};
