import { ChartColumn, PieChart, TrendingUp } from "lucide-react";
import type {
  TableChartAggregation,
  TableChartDateGranularity,
  TableChartType,
  TableFieldType,
  TableSelectColor,
  TableViewLayout,
} from "@edgeever/shared";
import { SELECT_OPTION_THEME } from "@/lib/select-option-theme";
import { formatChartNumber, type ChartBucket } from "@/lib/table-chart";

export type TableChartLayout = Extract<TableViewLayout, { type: "chart" }>;

export const CHART_COLOR_CLASSES: Record<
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

export const CHART_TYPE_META: Record<
  TableChartType,
  { icon: typeof ChartColumn; labelKey: string }
> = {
  bar: { icon: ChartColumn, labelKey: "structuredTable.views.chartBar" },
  line: { icon: TrendingUp, labelKey: "structuredTable.views.chartLine" },
  donut: { icon: PieChart, labelKey: "structuredTable.views.chartDonut" },
};

export const AGGREGATION_LABEL_KEYS: Record<TableChartAggregation, string> = {
  count: "structuredTable.views.chartCount",
  sum: "structuredTable.views.chartSum",
  avg: "structuredTable.views.chartAvg",
};

export const GRANULARITY_LABEL_KEYS: Record<TableChartDateGranularity, string> = {
  day: "structuredTable.views.chartDay",
  week: "structuredTable.views.chartWeek",
  month: "structuredTable.views.chartMonth",
};

export const isDateGroupType = (type: TableFieldType | undefined): boolean =>
  type === "date" || type === "datetime";

export function resolveBucketColor(
  bucket: ChartBucket,
  chartType: TableChartType,
  groupFieldType: TableFieldType | undefined,
): TableSelectColor {
  if (bucket.isEmpty || bucket.isOther) return "gray";
  if (chartType === "line") return "green";
  if (chartType === "bar" && isDateGroupType(groupFieldType)) return "green";
  return bucket.color;
}

export function formatSharePercent(share: number): string {
  const pct = Math.max(0, Math.min(100, share * 100));
  if (pct === 0) return "0%";
  if (pct < 0.1) return "<0.1%";
  return `${formatChartNumber(pct)}%`;
}

export function truncateLabel(text: string, maxChars: number): string {
  if (maxChars <= 1) return text.slice(0, 1);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

export function computeAxisLabelStep(count: number, slotWidth: number): { step: number; maxChars: number } {
  if (count <= 1) return { step: 1, maxChars: 24 };
  const minLabelWidth = 64;
  const step = Math.max(1, Math.ceil(minLabelWidth / Math.max(1, slotWidth)));
  const availableWidth = slotWidth * step - 8;
  const maxChars = Math.max(4, Math.min(18, Math.floor(availableWidth / 6.6)));
  return { step, maxChars };
}

export function buildRoundedBarPath(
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

export function buildDonutArcPath(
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
