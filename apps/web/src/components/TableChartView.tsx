import { useId, useMemo, useState } from "react";
import { ChartColumn, Info, PieChart, Plus, TrendingUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  TABLE_CHART_AGGREGATIONS,
  TABLE_CHART_DATE_GRANULARITIES,
  TABLE_CHART_TYPES,
  type TableChartAggregation,
  type TableChartDateGranularity,
  type TableChartType,
  type TableField,
  type TableFieldType,
  type TableRecord,
  type TableSelectColor,
  type TableViewLayout,
} from "@edgeever/shared";
import { SELECT_OPTION_THEME } from "@/lib/select-option-theme";
import {
  buildTableChartData,
  computeChartYAxis,
  eligibleChartGroupFields,
  eligibleChartValueFields,
  formatChartAxisValue,
  formatChartNumber,
  type ChartBucket,
} from "@/lib/table-chart";
import { TableOption, TableSelect } from "./TableSelect";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

type TableChartLayout = Extract<TableViewLayout, { type: "chart" }>;

const CHART_COLOR_CLASSES: Record<
  TableSelectColor,
  { fill: string; stroke: string; dot: string; bar: string }
> = {
  blue: {
    fill: "fill-[#3b82f6] dark:fill-[#60a5fa]",
    stroke: "stroke-[#3b82f6] dark:stroke-[#60a5fa]",
    dot: SELECT_OPTION_THEME.blue.dotClassName,
    bar: "bg-[#3b82f6] dark:bg-[#60a5fa]",
  },
  rose: {
    fill: "fill-[#df535c] dark:fill-[#eb757e]",
    stroke: "stroke-[#df535c] dark:stroke-[#eb757e]",
    dot: SELECT_OPTION_THEME.rose.dotClassName,
    bar: "bg-[#df535c] dark:bg-[#eb757e]",
  },
  purple: {
    fill: "fill-[#8462d6] dark:fill-[#a486e8]",
    stroke: "stroke-[#8462d6] dark:stroke-[#a486e8]",
    dot: SELECT_OPTION_THEME.purple.dotClassName,
    bar: "bg-[#8462d6] dark:bg-[#a486e8]",
  },
  amber: {
    fill: "fill-[#d99b1e] dark:fill-[#e8b44c]",
    stroke: "stroke-[#d99b1e] dark:stroke-[#e8b44c]",
    dot: SELECT_OPTION_THEME.amber.dotClassName,
    bar: "bg-[#d99b1e] dark:bg-[#e8b44c]",
  },
  orange: {
    fill: "fill-[#e07234] dark:fill-[#eb8d56]",
    stroke: "stroke-[#e07234] dark:stroke-[#eb8d56]",
    dot: SELECT_OPTION_THEME.orange.dotClassName,
    bar: "bg-[#e07234] dark:bg-[#eb8d56]",
  },
  green: {
    fill: "fill-[#16a06e] dark:fill-[#34c38f]",
    stroke: "stroke-[#16a06e] dark:stroke-[#34c38f]",
    dot: SELECT_OPTION_THEME.green.dotClassName,
    bar: "bg-[#16a06e] dark:bg-[#34c38f]",
  },
  teal: {
    fill: "fill-[#1f969e] dark:fill-[#42b8c0]",
    stroke: "stroke-[#1f969e] dark:stroke-[#42b8c0]",
    dot: SELECT_OPTION_THEME.teal.dotClassName,
    bar: "bg-[#1f969e] dark:bg-[#42b8c0]",
  },
  pink: {
    fill: "fill-[#d15693] dark:fill-[#e37db0]",
    stroke: "stroke-[#d15693] dark:stroke-[#e37db0]",
    dot: SELECT_OPTION_THEME.pink.dotClassName,
    bar: "bg-[#d15693] dark:bg-[#e37db0]",
  },
  gray: {
    fill: "fill-[#8c95a0] dark:fill-[#8e95a0]",
    stroke: "stroke-[#8c95a0] dark:stroke-[#8e95a0]",
    dot: SELECT_OPTION_THEME.gray.dotClassName,
    bar: "bg-[#8c95a0] dark:bg-[#8e95a0]",
  },
};

const CHART_TYPE_META: Record<
  TableChartType,
  { icon: typeof ChartColumn; labelKey: string }
> = {
  bar: { icon: ChartColumn, labelKey: "structuredTable.views.chartBar" },
  line: { icon: TrendingUp, labelKey: "structuredTable.views.chartLine" },
  donut: { icon: PieChart, labelKey: "structuredTable.views.chartDonut" },
};

const AGGREGATION_LABEL_KEYS: Record<TableChartAggregation, string> = {
  count: "structuredTable.views.chartCount",
  sum: "structuredTable.views.chartSum",
  avg: "structuredTable.views.chartAvg",
};

const GRANULARITY_LABEL_KEYS: Record<TableChartDateGranularity, string> = {
  day: "structuredTable.views.chartDay",
  week: "structuredTable.views.chartWeek",
  month: "structuredTable.views.chartMonth",
};

const selectTriggerClass =
  "h-7 w-auto min-w-[7rem] max-w-[12.5rem] rounded-md border border-slate-200 bg-card px-2.5 text-xs text-slate-800 shadow-none focus-visible:ring-2 focus-visible:ring-slate-900/15";

const isDateGroupType = (type: TableFieldType | undefined): boolean =>
  type === "date" || type === "datetime";

function resolveBucketColor(
  bucket: ChartBucket,
  chartType: TableChartType,
  groupFieldType: TableFieldType | undefined,
): TableSelectColor {
  if (bucket.isEmpty || bucket.isOther) return "gray";
  if (chartType === "line") return "green";
  if (chartType === "bar" && isDateGroupType(groupFieldType)) return "green";
  return bucket.color;
}

function formatSharePercent(share: number): string {
  const pct = Math.max(0, Math.min(100, share * 100));
  if (pct === 0) return "0%";
  if (pct < 0.1) return "<0.1%";
  return `${formatChartNumber(pct)}%`;
}

function truncateLabel(text: string, maxChars: number): string {
  if (maxChars <= 1) return text.slice(0, 1);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

function computeAxisLabelStep(count: number, slotWidth: number): { step: number; maxChars: number } {
  if (count <= 1) return { step: 1, maxChars: 24 };
  const minLabelWidth = 64;
  const step = Math.max(1, Math.ceil(minLabelWidth / Math.max(1, slotWidth)));
  const availableWidth = slotWidth * step - 8;
  const maxChars = Math.max(4, Math.min(18, Math.floor(availableWidth / 6.6)));
  return { step, maxChars };
}

function buildRoundedBarPath(
  x: number,
  yTop: number,
  yBottom: number,
  width: number,
  negative: boolean,
): string {
  const height = Math.max(0, yBottom - yTop);
  const r = Math.min(5, width / 2, height);
  if (negative) {
    return [
      `M ${x.toFixed(2)} ${yTop.toFixed(2)}`,
      `L ${(x + width).toFixed(2)} ${yTop.toFixed(2)}`,
      `L ${(x + width).toFixed(2)} ${(yBottom - r).toFixed(2)}`,
      `Q ${(x + width).toFixed(2)} ${yBottom.toFixed(2)} ${(x + width - r).toFixed(2)} ${yBottom.toFixed(2)}`,
      `L ${(x + r).toFixed(2)} ${yBottom.toFixed(2)}`,
      `Q ${x.toFixed(2)} ${yBottom.toFixed(2)} ${x.toFixed(2)} ${(yBottom - r).toFixed(2)}`,
      "Z",
    ].join(" ");
  }
  return [
    `M ${x.toFixed(2)} ${yBottom.toFixed(2)}`,
    `L ${x.toFixed(2)} ${(yTop + r).toFixed(2)}`,
    `Q ${x.toFixed(2)} ${yTop.toFixed(2)} ${(x + r).toFixed(2)} ${yTop.toFixed(2)}`,
    `L ${(x + width - r).toFixed(2)} ${yTop.toFixed(2)}`,
    `Q ${(x + width).toFixed(2)} ${yTop.toFixed(2)} ${(x + width).toFixed(2)} ${(yTop + r).toFixed(2)}`,
    `L ${(x + width).toFixed(2)} ${yBottom.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function buildDonutArcPath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  const x1 = cx + outerRadius * Math.cos(startAngle);
  const y1 = cy + outerRadius * Math.sin(startAngle);
  const x2 = cx + outerRadius * Math.cos(endAngle);
  const y2 = cy + outerRadius * Math.sin(endAngle);
  const x3 = cx + innerRadius * Math.cos(endAngle);
  const y3 = cy + innerRadius * Math.sin(endAngle);
  const x4 = cx + innerRadius * Math.cos(startAngle);
  const y4 = cy + innerRadius * Math.sin(startAngle);
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function BarChartCanvas({
  buckets,
  minValue,
  maxValue,
  integerOnly,
  groupFieldType,
  activeKey,
  focusedKey,
  ariaLabel,
  onHover,
  onFocus,
  onTogglePin,
}: {
  buckets: readonly ChartBucket[];
  minValue: number;
  maxValue: number;
  integerOnly: boolean;
  groupFieldType: TableFieldType | undefined;
  activeKey: string | null;
  focusedKey: string | null;
  ariaLabel: string;
  onHover: (key: string | null) => void;
  onFocus: (key: string | null) => void;
  onTogglePin: (key: string) => void;
}) {
  const width = 720;
  const height = 310;
  const padLeft = 56;
  const padRight = 20;
  const padTop = 22;
  const padBottom = 46;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const yAxis = useMemo(
    () => computeChartYAxis(minValue, maxValue, 4, integerOnly),
    [minValue, maxValue, integerOnly],
  );
  const domainSpan = Math.max(1e-9, yAxis.max - yAxis.min);
  const yScale = (val: number) => padTop + ((yAxis.max - val) / domainSpan) * plotHeight;
  const zeroY = yScale(0);

  const slotWidth = plotWidth / Math.max(1, buckets.length);
  const barWidth = Math.max(10, Math.min(48, slotWidth * 0.62));
  const { step: labelStep, maxChars } = computeAxisLabelStep(buckets.length, slotWidth);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className="block h-auto w-full select-none overflow-visible"
      onMouseLeave={() => onHover(null)}
    >
      {yAxis.ticks.map((tick) => {
        const y = yScale(tick);
        const isZero = tick === 0;
        return (
          <g key={tick}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={y}
              y2={y}
              strokeDasharray={isZero ? undefined : "3 4"}
              strokeWidth={isZero ? 1.25 : 1}
              className={isZero ? "stroke-border" : "stroke-border/75"}
            />
            <text
              x={padLeft - 10}
              y={y}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-muted-foreground text-[11px] tabular-nums"
            >
              {formatChartAxisValue(tick)}
            </text>
          </g>
        );
      })}

      {buckets.map((bucket, index) => {
        const slotX = padLeft + index * slotWidth;
        const centerX = slotX + slotWidth / 2;
        const barX = centerX - barWidth / 2;
        const valueY = yScale(bucket.value);
        const isNegative = bucket.value < 0;
        const isZeroVal = bucket.value === 0;
        const barTop = isZeroVal ? zeroY - 2 : isNegative ? zeroY : valueY;
        const barBottom = isZeroVal ? zeroY : isNegative ? valueY : zeroY;
        const colorKey = resolveBucketColor(bucket, "bar", groupFieldType);
        const palette = CHART_COLOR_CLASSES[colorKey];
        const isActive = activeKey === bucket.key;
        const isFocused = focusedKey === bucket.key;
        const dimmed = activeKey !== null && !isActive;
        const showLabel =
          index % labelStep === 0 || (index === buckets.length - 1 && (buckets.length - 1) % labelStep >= Math.ceil(labelStep / 2));

        const calloutY = isNegative
          ? Math.min(height - padBottom - 4, barBottom + 13)
          : Math.max(12, barTop - 7);

        return (
          <g
            key={bucket.key}
            tabIndex={0}
            role="button"
            aria-label={`${bucket.label}: ${formatChartNumber(bucket.value)}`}
            className="cursor-pointer outline-none"
            onMouseEnter={() => onHover(bucket.key)}
            onFocus={() => onFocus(bucket.key)}
            onBlur={() => onFocus(null)}
            onClick={() => onTogglePin(bucket.key)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onTogglePin(bucket.key);
              }
            }}
          >
            <rect
              x={slotX}
              y={padTop}
              width={slotWidth}
              height={plotHeight + padBottom - 8}
              fill="transparent"
            />
            {isActive && (
              <rect
                x={slotX + 2}
                y={padTop}
                width={Math.max(0, slotWidth - 4)}
                height={plotHeight}
                rx={6}
                className="fill-muted/45"
              />
            )}
            {isZeroVal ? (
              <rect
                x={barX}
                y={zeroY - 2}
                width={barWidth}
                height={2}
                rx={1}
                className={`${palette.fill} transition-opacity duration-150 ${dimmed ? "opacity-35" : "opacity-60"}`}
              />
            ) : (
              <path
                d={buildRoundedBarPath(barX, barTop, barBottom, barWidth, isNegative)}
                className={`${palette.fill} transition-opacity duration-150 ${dimmed ? "opacity-45" : "opacity-100"}`}
              />
            )}
            {isFocused && (
              <rect
                x={barX - 2.5}
                y={barTop - 2.5}
                width={barWidth + 5}
                height={Math.max(4, barBottom - barTop) + 5}
                rx={6}
                fill="none"
                strokeWidth={2}
                className="stroke-ring"
              />
            )}
            {isActive && (
              <text
                x={centerX}
                y={calloutY}
                textAnchor="middle"
                className="fill-foreground text-[11px] font-semibold tabular-nums"
              >
                {formatChartAxisValue(bucket.value)}
              </text>
            )}
            {showLabel && (
              <text
                x={centerX}
                y={height - padBottom + 20}
                textAnchor="middle"
                className={`text-[11px] transition-colors ${isActive ? "fill-foreground font-medium" : "fill-muted-foreground"}`}
              >
                {truncateLabel(bucket.label, maxChars)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function LineChartCanvas({
  buckets,
  minValue,
  maxValue,
  integerOnly,
  activeKey,
  focusedKey,
  ariaLabel,
  onHover,
  onFocus,
  onTogglePin,
}: {
  buckets: readonly ChartBucket[];
  minValue: number;
  maxValue: number;
  integerOnly: boolean;
  activeKey: string | null;
  focusedKey: string | null;
  ariaLabel: string;
  onHover: (key: string | null) => void;
  onFocus: (key: string | null) => void;
  onTogglePin: (key: string) => void;
}) {
  const gradientId = useId();
  const width = 720;
  const height = 310;
  const padLeft = 56;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 46;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const horizontalInset = buckets.length > 1 ? 16 : 0;
  const usableWidth = Math.max(1, plotWidth - horizontalInset * 2);

  const yAxis = useMemo(
    () => computeChartYAxis(minValue, maxValue, 4, integerOnly),
    [minValue, maxValue, integerOnly],
  );
  const domainSpan = Math.max(1e-9, yAxis.max - yAxis.min);
  const yScale = (val: number) => padTop + ((yAxis.max - val) / domainSpan) * plotHeight;
  const zeroY = yScale(0);
  const baselineY = Math.max(padTop, Math.min(padTop + plotHeight, zeroY));

  const points = useMemo(
    () =>
      buckets.map((bucket, index) => {
        const x =
          buckets.length === 1
            ? padLeft + plotWidth / 2
            : padLeft + horizontalInset + (index / (buckets.length - 1)) * usableWidth;
        const y = yScale(bucket.value);
        return { bucket, x, y, index };
      }),
    [buckets, plotWidth, horizontalInset, usableWidth, yAxis.max, domainSpan],
  );

  const linePath = useMemo(() => {
    if (points.length < 2) return "";
    return points
      .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
      .join(" ");
  }, [points]);

  const areaPath = useMemo(() => {
    if (points.length < 2) return "";
    const first = points[0]!;
    const last = points[points.length - 1]!;
    return `${linePath} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
  }, [linePath, points, baselineY]);

  const slotWidth = buckets.length > 1 ? usableWidth / (buckets.length - 1) : plotWidth;
  const { step: labelStep, maxChars } = computeAxisLabelStep(buckets.length, slotWidth);
  const activePoint = points.find((pt) => pt.bucket.key === activeKey) ?? null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className="block h-auto w-full select-none overflow-visible"
      onMouseLeave={() => onHover(null)}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--brand-green)" stopOpacity={0.22} />
          <stop offset="100%" stopColor="var(--brand-green)" stopOpacity={0.01} />
        </linearGradient>
      </defs>

      {yAxis.ticks.map((tick) => {
        const y = yScale(tick);
        const isZero = tick === 0;
        return (
          <g key={tick}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={y}
              y2={y}
              strokeDasharray={isZero ? undefined : "3 4"}
              strokeWidth={isZero ? 1.25 : 1}
              className={isZero ? "stroke-border" : "stroke-border/75"}
            />
            <text
              x={padLeft - 10}
              y={y}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-muted-foreground text-[11px] tabular-nums"
            >
              {formatChartAxisValue(tick)}
            </text>
          </g>
        );
      })}

      {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}

      {linePath && (
        <path
          d={linePath}
          fill="none"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-[#16a06e] dark:stroke-[#48b88c]"
        />
      )}

      {activePoint && (
        <line
          x1={activePoint.x}
          x2={activePoint.x}
          y1={padTop}
          y2={padTop + plotHeight}
          strokeDasharray="2 3"
          strokeWidth={1}
          className="stroke-border"
        />
      )}

      {points.map(({ bucket, x, y, index }) => {
        const isActive = activeKey === bucket.key;
        const isFocused = focusedKey === bucket.key;
        const colorKey = resolveBucketColor(bucket, "line", undefined);
        const palette = CHART_COLOR_CLASSES[colorKey];
        const prevX = index === 0 ? padLeft : (points[index - 1]!.x + x) / 2;
        const nextX = index === points.length - 1 ? width - padRight : (x + points[index + 1]!.x) / 2;
        const showLabel =
          index % labelStep === 0 || (index === buckets.length - 1 && (buckets.length - 1) % labelStep >= Math.ceil(labelStep / 2));
        const calloutY = y > padTop + 20 ? y - 12 : y + 18;

        return (
          <g
            key={bucket.key}
            tabIndex={0}
            role="button"
            aria-label={`${bucket.label}: ${formatChartNumber(bucket.value)}`}
            className="cursor-pointer outline-none"
            onMouseEnter={() => onHover(bucket.key)}
            onFocus={() => onFocus(bucket.key)}
            onBlur={() => onFocus(null)}
            onClick={() => onTogglePin(bucket.key)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onTogglePin(bucket.key);
              }
            }}
          >
            <rect
              x={prevX}
              y={padTop}
              width={Math.max(8, nextX - prevX)}
              height={plotHeight + padBottom - 8}
              fill="transparent"
            />
            {isActive && (
              <circle
                cx={x}
                cy={y}
                r={10}
                fillOpacity={0.18}
                className={palette.fill}
              />
            )}
            {isFocused && (
              <circle
                cx={x}
                cy={y}
                r={8.5}
                fill="none"
                strokeWidth={2}
                className="stroke-ring"
              />
            )}
            <circle
              cx={x}
              cy={y}
              r={isActive ? 5 : 3.5}
              strokeWidth={2}
              className={`${palette.fill} stroke-card transition-all duration-150`}
            />
            {isActive && (
              <text
                x={x}
                y={calloutY}
                textAnchor="middle"
                className="fill-foreground text-[11px] font-semibold tabular-nums"
              >
                {formatChartAxisValue(bucket.value)}
              </text>
            )}
            {showLabel && (
              <text
                x={x}
                y={height - padBottom + 20}
                textAnchor="middle"
                className={`text-[11px] transition-colors ${isActive ? "fill-foreground font-medium" : "fill-muted-foreground"}`}
              >
                {truncateLabel(bucket.label, maxChars)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function DonutChartCanvas({
  buckets,
  centerValue,
  centerLabel,
  activeKey,
  focusedKey,
  ariaLabel,
  onHover,
  onFocus,
  onTogglePin,
}: {
  buckets: readonly ChartBucket[];
  centerValue: string;
  centerLabel: string;
  activeKey: string | null;
  focusedKey: string | null;
  ariaLabel: string;
  onHover: (key: string | null) => void;
  onFocus: (key: string | null) => void;
  onTogglePin: (key: string) => void;
}) {
  const cx = 110;
  const cy = 110;
  const outerRadius = 88;
  const innerRadius = 58;

  const slices = useMemo(() => {
    const total = buckets.reduce((acc, bucket) => acc + Math.max(0, bucket.value), 0);
    if (total <= 0) return [];
    let angle = -Math.PI / 2;
    return buckets.map((bucket) => {
      const span = (Math.max(0, bucket.value) / total) * Math.PI * 2;
      const startAngle = angle;
      const endAngle = angle + span;
      angle = endAngle;
      return { bucket, startAngle, endAngle, span };
    });
  }, [buckets]);

  const activeBucket = buckets.find((bucket) => bucket.key === activeKey) ?? null;
  const displayPrimary = activeBucket ? formatChartNumber(activeBucket.value) : centerValue;
  const displaySecondary = activeBucket ? formatSharePercent(activeBucket.share) : centerLabel;
  const primaryFontClass =
    displayPrimary.length > 10
      ? "text-sm"
      : displayPrimary.length > 7
        ? "text-base"
        : "text-xl";

  return (
    <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[minmax(200px,248px)_1fr]">
      <div className="flex items-center justify-center">
        <svg
          viewBox="0 0 220 220"
          role="img"
          aria-label={ariaLabel}
          className="block w-full max-w-[228px] select-none overflow-visible"
          onMouseLeave={() => onHover(null)}
        >
          {slices.length === 1 ? (
            (() => {
              const single = slices[0]!;
              const palette = CHART_COLOR_CLASSES[single.bucket.color];
              const isActive = activeKey === single.bucket.key;
              const isFocused = focusedKey === single.bucket.key;
              return (
                <g
                  tabIndex={0}
                  role="button"
                  aria-label={`${single.bucket.label}: ${formatChartNumber(single.bucket.value)} (${formatSharePercent(single.bucket.share)})`}
                  className="cursor-pointer outline-none"
                  onMouseEnter={() => onHover(single.bucket.key)}
                  onFocus={() => onFocus(single.bucket.key)}
                  onBlur={() => onFocus(null)}
                  onClick={() => onTogglePin(single.bucket.key)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onTogglePin(single.bucket.key);
                    }
                  }}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={(outerRadius + innerRadius) / 2}
                    fill="none"
                    strokeWidth={isActive ? outerRadius - innerRadius + 4 : outerRadius - innerRadius}
                    className={`${palette.stroke} transition-all duration-150`}
                  />
                  {isFocused && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={outerRadius + 4}
                      fill="none"
                      strokeWidth={2}
                      className="stroke-ring"
                    />
                  )}
                </g>
              );
            })()
          ) : (
            slices.map(({ bucket, startAngle, endAngle }) => {
              const palette = CHART_COLOR_CLASSES[bucket.color];
              const isActive = activeKey === bucket.key;
              const isFocused = focusedKey === bucket.key;
              const dimmed = activeKey !== null && !isActive;
              const rOut = isActive ? outerRadius + 4 : outerRadius;

              return (
                <g
                  key={bucket.key}
                  tabIndex={0}
                  role="button"
                  aria-label={`${bucket.label}: ${formatChartNumber(bucket.value)} (${formatSharePercent(bucket.share)})`}
                  className="cursor-pointer outline-none"
                  onMouseEnter={() => onHover(bucket.key)}
                  onFocus={() => onFocus(bucket.key)}
                  onBlur={() => onFocus(null)}
                  onClick={() => onTogglePin(bucket.key)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onTogglePin(bucket.key);
                    }
                  }}
                >
                  <path
                    d={buildDonutArcPath(cx, cy, rOut, innerRadius, startAngle, endAngle)}
                    strokeWidth={2}
                    className={`${palette.fill} stroke-card transition-all duration-150 ${dimmed ? "opacity-45" : "opacity-100"}`}
                  />
                  {isFocused && (
                    <path
                      d={buildDonutArcPath(cx, cy, rOut + 3, innerRadius - 2, startAngle, endAngle)}
                      fill="none"
                      strokeWidth={2}
                      className="stroke-ring"
                    />
                  )}
                </g>
              );
            })
          )}

          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            dominantBaseline="central"
            className={`fill-foreground font-semibold tabular-nums ${primaryFontClass}`}
          >
            {displayPrimary}
          </text>
          <text
            x={cx}
            y={cy + 16}
            textAnchor="middle"
            dominantBaseline="central"
            className="fill-muted-foreground text-[11px] tabular-nums"
          >
            {truncateLabel(displaySecondary, 14)}
          </text>
        </svg>
      </div>

      <ul className="max-h-[272px] space-y-1.5 overflow-y-auto pr-1">
        {buckets.map((bucket) => {
          const palette = CHART_COLOR_CLASSES[bucket.color];
          const isActive = activeKey === bucket.key;
          const pctWidth = Math.max(bucket.share * 100, bucket.value > 0 ? 1.5 : 0);
          return (
            <li key={bucket.key}>
              <button
                type="button"
                aria-pressed={isActive}
                onMouseEnter={() => onHover(bucket.key)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onFocus(bucket.key)}
                onBlur={() => onFocus(null)}
                onClick={() => onTogglePin(bucket.key)}
                className={`flex w-full flex-col gap-1.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isActive ? "bg-muted/80" : "hover:bg-muted/50"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={`size-2.5 shrink-0 rounded-full ${palette.dot}`} aria-hidden="true" />
                    <span className="truncate text-xs font-medium text-foreground">{bucket.label}</span>
                  </span>
                  <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
                    <span className="text-xs font-semibold text-foreground">
                      {formatChartNumber(bucket.value)}
                    </span>
                    <span className="w-11 text-right text-[11px] text-muted-foreground">
                      {formatSharePercent(bucket.share)}
                    </span>
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${palette.bar}`}
                    style={{ width: `${Math.min(100, pctWidth)}%` }}
                  />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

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
