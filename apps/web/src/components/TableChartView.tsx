import { useMemo, useState } from "react";
import { Info, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  TABLE_CHART_AGGREGATIONS,
  TABLE_CHART_DATE_GRANULARITIES,
  TABLE_CHART_TYPES,
  type TableChartAggregation,
  type TableChartDateGranularity,
  type TableField,
  type TableRecord,
} from "@edgeever/shared";
import {
  buildTableChartData,
  eligibleChartGroupFields,
  eligibleChartValueFields,
  formatChartNumber,
} from "@/lib/table-chart";
import { TableOption, TableSelect } from "./TableSelect";
import {
  AGGREGATION_LABEL_KEYS,
  CHART_COLOR_CLASSES,
  CHART_TYPE_META,
  GRANULARITY_LABEL_KEYS,
  formatSharePercent,
  isDateGroupType,
  resolveBucketColor,
  type TableChartLayout,
} from "./table-chart/chart-helpers";
import { BarChartCanvas, DonutChartCanvas, LineChartCanvas } from "./table-chart/TableChartCanvases";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

const selectTriggerClass =
  "h-7 w-auto min-w-[7rem] max-w-[12.5rem] rounded-md border border-slate-200 bg-card px-2.5 text-xs text-slate-800 shadow-none focus-visible:ring-2 focus-visible:ring-slate-900/15";

export function TableChartView({
  layout,
  fields,
  records,
  readOnly,
  onUpdateLayout,
  onAddNumberField,
}: {
  layout: TableChartLayout;
  fields: TableField[];
  records: TableRecord[];
  readOnly: boolean;
  onUpdateLayout: (next: TableChartLayout) => void;
  onAddNumberField?: () => void;
}) {
  const { t } = useTranslation();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  const groupFields = useMemo(() => eligibleChartGroupFields(fields), [fields]);
  const numberFields = useMemo(() => eligibleChartValueFields(fields), [fields]);

  const emptyLabel = t("structuredTable.views.chartEmpty");
  const otherLabel = t("structuredTable.views.chartOther");
  const checkedLabel = t("structuredTable.views.checked");
  const uncheckedLabel = t("structuredTable.views.unchecked");

  const dataset = useMemo(
    () =>
      buildTableChartData({
        layout,
        fields,
        records,
        labels: {
          empty: emptyLabel,
          other: otherLabel,
          checked: checkedLabel,
          unchecked: uncheckedLabel,
        },
      }),
    [layout, fields, records, emptyLabel, otherLabel, checkedLabel, uncheckedLabel],
  );

  const positiveDonutBuckets = useMemo(
    () => dataset.buckets.filter((bucket) => bucket.value > 0),
    [dataset.buckets],
  );

  const displayedBuckets =
    layout.chartType === "donut" ? positiveDonutBuckets : dataset.buckets;

  const activeKey = hoveredKey ?? focusedKey ?? pinnedKey;
  const activeBucket =
    activeKey !== null
      ? displayedBuckets.find((bucket) => bucket.key === activeKey) ?? null
      : null;

  const groupField = dataset.groupField ?? groupFields.find((field) => field.id === layout.groupFieldId) ?? null;
  const valueField =
    layout.aggregation === "count"
      ? null
      : (dataset.valueField ?? numberFields.find((field) => field.id === layout.valueFieldId) ?? null);
  const groupIsDate = isDateGroupType(groupField?.type);
  const activeGranularity: TableChartDateGranularity = layout.dateGranularity ?? "month";

  const emitLayout = (patch: Partial<TableChartLayout>) => {
    if (readOnly) return;
    const nextChartType = patch.chartType ?? layout.chartType;
    const nextGroupFieldId = patch.groupFieldId ?? layout.groupFieldId;
    const nextGroupField = groupFields.find((field) => field.id === nextGroupFieldId);
    if (!nextGroupField) return;

    const nextAggregation = patch.aggregation ?? layout.aggregation;
    let nextValueFieldId: string | undefined;
    if (nextAggregation !== "count") {
      const requested = "valueFieldId" in patch ? patch.valueFieldId : layout.valueFieldId;
      nextValueFieldId = numberFields.some((field) => field.id === requested)
        ? requested
        : numberFields[0]?.id;
      if (!nextValueFieldId) return;
    }

    const nextIsDate = isDateGroupType(nextGroupField.type);
    const nextGranularity = nextIsDate
      ? (("dateGranularity" in patch ? patch.dateGranularity : layout.dateGranularity) ?? "month")
      : undefined;

    const nextLayout: TableChartLayout = {
      type: "chart",
      chartType: nextChartType,
      groupFieldId: nextGroupField.id,
      aggregation: nextAggregation,
      ...(nextValueFieldId !== undefined ? { valueFieldId: nextValueFieldId } : {}),
      ...(nextGranularity !== undefined ? { dateGranularity: nextGranularity } : {}),
    };

    if (
      nextLayout.chartType === layout.chartType &&
      nextLayout.groupFieldId === layout.groupFieldId &&
      nextLayout.aggregation === layout.aggregation &&
      nextLayout.valueFieldId === layout.valueFieldId &&
      nextLayout.dateGranularity === layout.dateGranularity
    ) {
      return;
    }

    setHoveredKey(null);
    setFocusedKey(null);
    setPinnedKey(null);
    onUpdateLayout(nextLayout);
  };

  const togglePin = (key: string) => {
    setPinnedKey((prev) => (prev === key ? null : key));
  };

  const ActiveTypeIcon = CHART_TYPE_META[layout.chartType].icon;
  const activeTypeLabel = t(CHART_TYPE_META[layout.chartType].labelKey);
  const aggregationLabel = t(AGGREGATION_LABEL_KEYS[layout.aggregation]);
  const metricSummary =
    layout.aggregation === "count" || !valueField
      ? aggregationLabel
      : `${aggregationLabel} · ${valueField.name}`;
  const groupSummary = groupField
    ? groupIsDate
      ? `${groupField.name} · ${t(GRANULARITY_LABEL_KEYS[activeGranularity])}`
      : groupField.name
    : "";

  const hasPositiveShare = displayedBuckets.some((bucket) => bucket.share > 0);
  const activeVisualColor = activeBucket
    ? resolveBucketColor(activeBucket, layout.chartType, groupField?.type)
    : "gray";

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--workspace-memo-divider)] bg-transparent px-4 py-2">
        {readOnly ? (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1 text-xs font-medium text-foreground">
              <ActiveTypeIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
              {activeTypeLabel}
            </span>
            {groupSummary && (
              <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card/80 px-2.5 py-1 text-xs text-muted-foreground">
                <span>{t("structuredTable.views.chartGroupBy")}:</span>
                <span className="font-medium text-foreground">{groupSummary}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card/80 px-2.5 py-1 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{metricSummary}</span>
            </span>
          </>
        ) : (
          <>
            <div
              role="group"
              aria-label={t("structuredTable.views.chartType")}
              className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-card p-0.5"
            >
              {TABLE_CHART_TYPES.map((type) => {
                const { icon: Icon, labelKey } = CHART_TYPE_META[type];
                const pressed = layout.chartType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => emitLayout({ chartType: type })}
                    className={`inline-flex h-6 items-center gap-1.5 rounded px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 ${
                      pressed
                        ? "bg-workspace-selection font-medium text-slate-950"
                        : "text-slate-500 hover:bg-slate-100/80 hover:text-slate-900 dark:hover:bg-slate-200/40"
                    }`}
                  >
                    <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>{t(labelKey)}</span>
                  </button>
                );
              })}
            </div>

            {groupFields.length > 0 && (
              <TableSelect
                aria-label={t("structuredTable.views.chartGroupBy")}
                className={selectTriggerClass}
                value={layout.groupFieldId}
                onValueChange={(nextId) => emitLayout({ groupFieldId: nextId })}
              >
                {groupFields.map((field) => (
                  <TableOption key={field.id} value={field.id}>
                    {field.name}
                  </TableOption>
                ))}
              </TableSelect>
            )}

            {groupIsDate && (
              <TableSelect
                aria-label={t("structuredTable.views.chartGranularity")}
                className="h-7 w-auto min-w-[5.75rem] rounded-md border border-slate-200 bg-card px-2.5 text-xs text-slate-800 shadow-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
                value={activeGranularity}
                onValueChange={(nextUnit) =>
                  emitLayout({ dateGranularity: nextUnit as TableChartDateGranularity })
                }
              >
                {TABLE_CHART_DATE_GRANULARITIES.map((unit) => (
                  <TableOption key={unit} value={unit}>
                    {t(GRANULARITY_LABEL_KEYS[unit])}
                  </TableOption>
                ))}
              </TableSelect>
            )}

            <div className="inline-flex items-center gap-1.5">
              <TableSelect
                aria-label={t("structuredTable.views.chartAggregation")}
                className="h-7 w-auto min-w-[6.5rem] rounded-md border border-slate-200 bg-card px-2.5 text-xs text-slate-800 shadow-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
                value={layout.aggregation}
                onValueChange={(nextAgg) => {
                  const aggregation = nextAgg as TableChartAggregation;
                  if (aggregation === "count") {
                    emitLayout({ aggregation: "count", valueFieldId: undefined });
                  } else {
                    emitLayout({
                      aggregation,
                      valueFieldId: layout.valueFieldId ?? numberFields[0]?.id,
                    });
                  }
                }}
              >
                {TABLE_CHART_AGGREGATIONS.map((agg) => (
                  <TableOption
                    key={agg}
                    value={agg}
                    disabled={agg !== "count" && numberFields.length === 0}
                  >
                    {t(AGGREGATION_LABEL_KEYS[agg])}
                  </TableOption>
                ))}
              </TableSelect>

              {numberFields.length === 0 && (
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={t("structuredTable.views.chartNeedsNumberField")}
                        className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Info aria-hidden="true" className="size-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{t("structuredTable.views.chartNeedsNumberField")}</TooltipContent>
                  </Tooltip>
                  {onAddNumberField && (
                    <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-xs" onClick={onAddNumberField}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      {t("structuredTable.views.chartAddNumberField")}
                    </Button>
                  )}
                </>
              )}
            </div>

            {layout.aggregation !== "count" && numberFields.length > 0 && (
              <TableSelect
                aria-label={t("structuredTable.views.chartValueField")}
                className={selectTriggerClass}
                value={valueField?.id ?? numberFields[0]!.id}
                onValueChange={(nextFieldId) => emitLayout({ valueFieldId: nextFieldId })}
              >
                {numberFields.map((field) => (
                  <TableOption key={field.id} value={field.id}>
                    {field.name}
                  </TableOption>
                ))}
              </TableSelect>
            )}
          </>
        )}
      </div>

      <div className="p-4 sm:p-6">
        {displayedBuckets.length === 0 ? (
          <div className="flex min-h-[260px] flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-slate-200 bg-card px-6 py-12 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-400 dark:bg-slate-200/40">
              <ActiveTypeIcon aria-hidden="true" className="size-5" />
            </span>
            <p className="max-w-sm text-xs text-slate-500">
              {t("structuredTable.views.chartNoData")}
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-card p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="truncate text-sm font-medium text-foreground">{metricSummary}</h3>
                {groupSummary && (
                  <span className="truncate text-xs text-muted-foreground">
                    {groupSummary}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                <span>{t("structuredTable.views.chartRecords", { count: dataset.plottedRecords })}</span>
                {(layout.aggregation === "count" || layout.aggregation === "sum") && (
                  <span>
                    {t("structuredTable.views.chartTotal")}:{" "}
                    <strong className="font-semibold text-foreground">
                      {formatChartNumber(dataset.totalValue)}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            <div aria-live="polite" className="mb-3 flex min-h-7 items-center">
              {activeBucket ? (
                <div className="inline-flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border border-border/70 bg-muted/45 px-2.5 py-1 text-xs">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <span
                      className={`size-2 shrink-0 rounded-full ${CHART_COLOR_CLASSES[activeVisualColor].dot}`}
                      aria-hidden="true"
                    />
                    <span className="max-w-[16rem] truncate font-medium text-foreground">
                      {activeBucket.label}
                    </span>
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatChartNumber(activeBucket.value)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {t("structuredTable.views.chartRecords", { count: activeBucket.count })}
                  </span>
                  {hasPositiveShare && activeBucket.value >= 0 && (
                    <span className="text-muted-foreground tabular-nums">
                      {formatSharePercent(activeBucket.share)}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-xs text-muted-foreground/75" aria-hidden="true">
                  &nbsp;
                </span>
              )}
            </div>

            {layout.chartType === "bar" && (
              <BarChartCanvas
                buckets={displayedBuckets}
                minValue={dataset.minValue}
                maxValue={dataset.maxValue}
                integerOnly={layout.aggregation === "count"}
                groupFieldType={groupField?.type}
                activeKey={activeBucket?.key ?? null}
                focusedKey={focusedKey}
                ariaLabel={`${activeTypeLabel} · ${metricSummary}${groupSummary ? ` · ${groupSummary}` : ""}`}
                onHover={setHoveredKey}
                onFocus={setFocusedKey}
                onTogglePin={togglePin}
              />
            )}

            {layout.chartType === "line" && (
              <LineChartCanvas
                buckets={displayedBuckets}
                minValue={dataset.minValue}
                maxValue={dataset.maxValue}
                integerOnly={layout.aggregation === "count"}
                activeKey={activeBucket?.key ?? null}
                focusedKey={focusedKey}
                ariaLabel={`${activeTypeLabel} · ${metricSummary}${groupSummary ? ` · ${groupSummary}` : ""}`}
                onHover={setHoveredKey}
                onFocus={setFocusedKey}
                onTogglePin={togglePin}
              />
            )}

            {layout.chartType === "donut" && (
              <DonutChartCanvas
                buckets={displayedBuckets}
                centerValue={formatChartNumber(dataset.totalValue)}
                centerLabel={
                  layout.aggregation === "avg"
                    ? t("structuredTable.views.chartAvg")
                    : t("structuredTable.views.chartTotal")
                }
                activeKey={activeBucket?.key ?? null}
                focusedKey={focusedKey}
                ariaLabel={`${activeTypeLabel} · ${metricSummary}${groupSummary ? ` · ${groupSummary}` : ""}`}
                onHover={setHoveredKey}
                onFocus={setFocusedKey}
                onTogglePin={togglePin}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
