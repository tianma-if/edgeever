import {
  isCalendarDate,
  isChartGroupFieldType,
  isTableTimestamp,
  localCalendarDate,
  resolveTableSelectOptionColor,
  resolveTableSelectOptionColors,
  type TableChartDateGranularity,
  type TableField,
  type TableFieldType,
  type TableRecord,
  type TableSelectColor,
  type TableViewLayout,
} from "@edgeever/shared";

export type ChartBucket = {
  key: string;
  label: string;
  value: number;
  count: number;
  share: number;
  color: TableSelectColor;
  isEmpty?: boolean;
  isOther?: boolean;
};

export type ChartDataset = {
  buckets: ChartBucket[];
  totalRecords: number;
  plottedRecords: number;
  totalValue: number;
  maxValue: number;
  minValue: number;
  groupField: TableField | null;
  valueField: TableField | null;
};

export type ChartAxisScale = {
  min: number;
  max: number;
  ticks: number[];
};

const DEFAULT_GROUP_FIELD_PRIORITY: readonly TableFieldType[] = [
  "select",
  "multiSelect",
  "date",
  "datetime",
  "checkbox",
  "text",
  "number",
  "url",
];

const SERIES_PALETTE: readonly TableSelectColor[] = [
  "green",
  "blue",
  "teal",
  "amber",
  "purple",
  "orange",
  "rose",
  "pink",
];

const DONUT_BUCKET_LIMIT = 10;
const CARTESIAN_BUCKET_LIMIT = 24;

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

export function eligibleChartGroupFields(fields: readonly TableField[]): TableField[] {
  return fields.filter((field) => isChartGroupFieldType(field.type));
}

export function eligibleChartValueFields(fields: readonly TableField[]): TableField[] {
  return fields.filter((field) => field.type === "number");
}

export function pickDefaultChartGroupField(fields: readonly TableField[]): TableField | null {
  for (const type of DEFAULT_GROUP_FIELD_PRIORITY) {
    const match = fields.find((field) => field.type === type && isChartGroupFieldType(field.type));
    if (match) return match;
  }
  return null;
}

export function formatChartNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  if (rounded === 0) return "0";
  return NUMBER_FORMATTER.format(value < 0 ? -rounded : rounded);
}

export function formatChartAxisValue(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${formatChartNumber(value / 1_000_000_000)}B`;
  if (abs >= 1_000_000) return `${formatChartNumber(value / 1_000_000)}M`;
  if (abs >= 10_000) return `${formatChartNumber(value / 1_000)}K`;
  return formatChartNumber(value);
}

function niceStep(range: number, targetSteps: number, integerOnly: boolean): number {
  if (range <= 0 || !Number.isFinite(range)) return 1;
  const rough = range / Math.max(1, targetSteps);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / magnitude;
  let multiplier = 10;
  if (normalized <= 1) multiplier = 1;
  else if (normalized <= 2) multiplier = 2;
  else if (normalized <= 2.5) multiplier = integerOnly && magnitude < 10 ? 2 : 2.5;
  else if (normalized <= 5) multiplier = 5;
  const step = multiplier * magnitude;
  return integerOnly ? Math.max(1, Math.ceil(step)) : step;
}

export function computeChartYAxis(
  minValue: number,
  maxValue: number,
  targetSteps = 4,
  integerOnly = false,
): ChartAxisScale {
  const rawMin = Math.min(0, Number.isFinite(minValue) ? minValue : 0);
  const rawMax = Math.max(0, Number.isFinite(maxValue) ? maxValue : 0);
  if (rawMin === 0 && rawMax === 0) {
    return { min: 0, max: 1, ticks: [0, 1] };
  }
  const step = niceStep(rawMax - rawMin, targetSteps, integerOnly);
  const domainMin = normalizeZero(Math.floor(rawMin / step) * step);
  const domainMax = normalizeZero(Math.ceil(rawMax / step) * step);
  const ticks: number[] = [];
  const count = Math.max(1, Math.round((domainMax - domainMin) / step));
  for (let i = 0; i <= count; i += 1) {
    const rawTick = domainMin + i * step;
    const cleanTick = normalizeZero(Math.round(rawTick * 1e9) / 1e9);
    ticks.push(cleanTick);
  }
  return { min: domainMin, max: domainMax, ticks };
}

function parseCalendarDatePrefix(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length === 10) {
    return isCalendarDate(trimmed) ? trimmed : null;
  }
  if (trimmed.length > 10 && (trimmed[10] === "T" || trimmed[10] === " ")) {
    const prefix = trimmed.slice(0, 10);
    if (isCalendarDate(prefix) && Number.isFinite(Date.parse(trimmed))) {
      // The table shows a timestamp in local time, so count it on that day too.
      return isTableTimestamp(trimmed) ? localCalendarDate(new Date(trimmed)) : prefix;
    }
  }
  return null;
}

function toIsoWeekKey(ymd: string): string {
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(5, 7));
  const day = Number(ymd.slice(8, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayOfWeek);
  const isoYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNumber = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(weekNumber).padStart(2, "0")}`;
}

function formatDateBucketKey(ymd: string, granularity: TableChartDateGranularity): string {
  if (granularity === "day") return ymd;
  if (granularity === "week") return toIsoWeekKey(ymd);
  return ymd.slice(0, 7);
}

type InternalBucket = {
  key: string;
  label: string;
  count: number;
  sum: number;
  value: number;
  isEmpty: boolean;
  isOther: boolean;
  firstSeen: number;
  optionIndex?: number;
  dateKey?: string;
  numericValue?: number;
  checkboxValue?: boolean;
  rawSelectValue?: string;
};

export function buildTableChartData({
  layout,
  fields,
  records,
  labels,
}: {
  layout: Extract<TableViewLayout, { type: "chart" }>;
  fields: readonly TableField[];
  records: readonly TableRecord[];
  labels: {
    empty: string;
    other: string;
    checked: string;
    unchecked: string;
  };
}): ChartDataset {
  const groupField =
    fields.find((field) => field.id === layout.groupFieldId && isChartGroupFieldType(field.type)) ?? null;
  const valueField =
    layout.aggregation === "count"
      ? null
      : (fields.find((field) => field.id === layout.valueFieldId && field.type === "number") ?? null);

  const emptyResult: ChartDataset = {
    buckets: [],
    totalRecords: records.length,
    plottedRecords: 0,
    totalValue: 0,
    maxValue: 0,
    minValue: 0,
    groupField,
    valueField,
  };

  if (!groupField || (layout.aggregation !== "count" && !valueField) || records.length === 0) {
    return emptyResult;
  }

  const isDateField = groupField.type === "date" || groupField.type === "datetime";
  const dateGranularity: TableChartDateGranularity = layout.dateGranularity ?? "month";
  const isSelectLike = groupField.type === "select" || groupField.type === "multiSelect";
  const selectOptions = isSelectLike ? (groupField.options ?? []) : [];
  const selectOptionOrder = new Map(selectOptions.map((option, index) => [option, index]));
  const selectOptionColors = isSelectLike
    ? resolveTableSelectOptionColors(selectOptions, groupField.optionColors)
    : null;

  const grouped = new Map<string, InternalBucket>();
  let seenCounter = 0;

  const addSample = (
    key: string,
    label: string,
    sample: number,
    meta: {
      isEmpty: boolean;
      optionIndex?: number;
      dateKey?: string;
      numericValue?: number;
      checkboxValue?: boolean;
      rawSelectValue?: string;
    },
  ) => {
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = {
        key,
        label,
        count: 0,
        sum: 0,
        value: 0,
        isEmpty: meta.isEmpty,
        isOther: false,
        firstSeen: seenCounter++,
        optionIndex: meta.optionIndex,
        dateKey: meta.dateKey,
        numericValue: meta.numericValue,
        checkboxValue: meta.checkboxValue,
        rawSelectValue: meta.rawSelectValue,
      };
      grouped.set(key, bucket);
    }
    bucket.count += 1;
    bucket.sum += sample;
  };

  for (const record of records) {
    let sample = 1;
    if (layout.aggregation !== "count" && valueField) {
      const rawMetric = record.cells[valueField.id];
      if (typeof rawMetric !== "number" || !Number.isFinite(rawMetric)) {
        continue;
      }
      sample = rawMetric;
    }

    const rawGroup = record.cells[groupField.id];
    if (groupField.type === "multiSelect") {
      const tags = Array.isArray(rawGroup)
        ? [...new Set(rawGroup.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim()))]
        : [];
      if (tags.length === 0) {
        addSample("empty", labels.empty, sample, { isEmpty: true });
      } else {
        for (const tag of tags) {
          addSample(`v:${tag}`, tag, sample, {
            isEmpty: false,
            rawSelectValue: tag,
            optionIndex: selectOptionOrder.get(tag),
          });
        }
      }
      continue;
    }

    let key: string;
    let label: string;
    let isEmpty = false;
    let optionIndex: number | undefined;
    let dateKey: string | undefined;
    let numericValue: number | undefined;
    let checkboxValue: boolean | undefined;
    let rawSelectValue: string | undefined;

    if (groupField.type === "select") {
      const text =
        typeof rawGroup === "string"
          ? rawGroup.trim()
          : rawGroup === null || rawGroup === undefined
            ? ""
            : String(rawGroup).trim();
      if (!text) {
        key = "empty";
        label = labels.empty;
        isEmpty = true;
      } else {
        key = `v:${text}`;
        label = text;
        rawSelectValue = text;
        optionIndex = selectOptionOrder.get(text);
      }
    } else if (isDateField) {
      const ymd = parseCalendarDatePrefix(rawGroup);
      if (!ymd) {
        key = "empty";
        label = labels.empty;
        isEmpty = true;
      } else {
        dateKey = formatDateBucketKey(ymd, dateGranularity);
        key = `v:${dateKey}`;
        label = dateKey;
      }
    } else if (groupField.type === "checkbox") {
      const checked = rawGroup === true;
      checkboxValue = checked;
      key = checked ? "v:true" : "v:false";
      label = checked ? labels.checked : labels.unchecked;
    } else if (groupField.type === "number") {
      if (typeof rawGroup === "number" && Number.isFinite(rawGroup)) {
        const cleanNum = normalizeZero(rawGroup);
        numericValue = cleanNum;
        key = `v:${cleanNum}`;
        label = String(cleanNum);
      } else {
        key = "empty";
        label = labels.empty;
        isEmpty = true;
      }
    } else {
      const text = rawGroup === null || rawGroup === undefined ? "" : String(rawGroup).trim();
      if (!text) {
        key = "empty";
        label = labels.empty;
        isEmpty = true;
      } else {
        key = `v:${text}`;
        label = text;
      }
    }

    addSample(key, label, sample, {
      isEmpty,
      optionIndex,
      dateKey,
      numericValue,
      checkboxValue,
      rawSelectValue,
    });
  }

  if (grouped.size === 0) {
    return emptyResult;
  }

  let emptyBucket: InternalBucket | null = null;
  const nonEmpty: InternalBucket[] = [];

  for (const bucket of grouped.values()) {
    const value =
      layout.aggregation === "count"
        ? bucket.count
        : layout.aggregation === "sum"
          ? bucket.sum
          : bucket.count > 0
            ? bucket.sum / bucket.count
            : 0;
    bucket.value = normalizeZero(value);
    if (bucket.isEmpty) {
      emptyBucket = bucket;
    } else {
      nonEmpty.push(bucket);
    }
  }

  if (groupField.type === "select") {
    nonEmpty.sort((a, b) => {
      const orderA = a.optionIndex ?? Number.POSITIVE_INFINITY;
      const orderB = b.optionIndex ?? Number.POSITIVE_INFINITY;
      if (orderA !== orderB) return orderA - orderB;
      return a.firstSeen - b.firstSeen;
    });
  } else if (isDateField) {
    nonEmpty.sort((a, b) => {
      const left = a.dateKey ?? "";
      const right = b.dateKey ?? "";
      return left < right ? -1 : left > right ? 1 : 0;
    });
  } else if (groupField.type === "checkbox") {
    nonEmpty.sort((a, b) => Number(b.checkboxValue) - Number(a.checkboxValue));
  } else if (groupField.type === "number" && layout.chartType === "line") {
    nonEmpty.sort((a, b) => (a.numericValue ?? 0) - (b.numericValue ?? 0));
  } else {
    nonEmpty.sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label);
    });
  }

  const maxBuckets = layout.chartType === "donut" ? DONUT_BUCKET_LIMIT : CARTESIAN_BUCKET_LIMIT;
  let finalInternal: InternalBucket[];

  if (isDateField && layout.chartType !== "donut") {
    const maxNonEmpty = emptyBucket ? maxBuckets - 1 : maxBuckets;
    const kept = nonEmpty.length > maxNonEmpty ? nonEmpty.slice(nonEmpty.length - maxNonEmpty) : nonEmpty;
    finalInternal = emptyBucket ? [...kept, emptyBucket] : kept;
  } else {
    const totalCount = nonEmpty.length + (emptyBucket ? 1 : 0);
    if (totalCount <= maxBuckets) {
      finalInternal = emptyBucket ? [...nonEmpty, emptyBucket] : nonEmpty;
    } else {
      const keepCount = Math.max(1, maxBuckets - 1 - (emptyBucket ? 1 : 0));
      const rankedIndices = nonEmpty
        .map((bucket, index) => ({ bucket, index }))
        .sort((a, b) => {
          if (layout.chartType === "donut") {
            const posA = Math.max(0, a.bucket.value);
            const posB = Math.max(0, b.bucket.value);
            if (posB !== posA) return posB - posA;
          }
          const magDiff = Math.abs(b.bucket.value) - Math.abs(a.bucket.value);
          if (magDiff !== 0) return magDiff;
          if (b.bucket.count !== a.bucket.count) return b.bucket.count - a.bucket.count;
          return a.index - b.index;
        });

      const keepSet = new Set(rankedIndices.slice(0, keepCount).map((entry) => entry.index));
      const kept: InternalBucket[] = [];
      let otherCount = 0;
      let otherSum = 0;

      for (let i = 0; i < nonEmpty.length; i += 1) {
        const bucket = nonEmpty[i]!;
        if (keepSet.has(i)) {
          kept.push(bucket);
        } else {
          otherCount += bucket.count;
          otherSum += bucket.sum;
        }
      }

      const otherValue =
        layout.aggregation === "count"
          ? otherCount
          : layout.aggregation === "sum"
            ? otherSum
            : otherCount > 0
              ? otherSum / otherCount
              : 0;

      const otherBucket: InternalBucket = {
        key: "other",
        label: labels.other,
        count: otherCount,
        sum: otherSum,
        value: normalizeZero(otherValue),
        isEmpty: false,
        isOther: true,
        firstSeen: Number.MAX_SAFE_INTEGER,
      };

      finalInternal = emptyBucket ? [...kept, otherBucket, emptyBucket] : [...kept, otherBucket];
    }
  }

  let paletteIndex = 0;
  const positiveTotal = finalInternal.reduce((acc, bucket) => acc + Math.max(0, bucket.value), 0);
  let plottedRecords = 0;
  let plottedSum = 0;

  const buckets: ChartBucket[] = finalInternal.map((bucket) => {
    plottedRecords += bucket.count;
    plottedSum += bucket.sum;

    let color: TableSelectColor;
    if (bucket.isEmpty || bucket.isOther) {
      color = "gray";
    } else if (groupField.type === "select" && bucket.rawSelectValue !== undefined) {
      color =
        selectOptionColors?.get(bucket.rawSelectValue) ??
        resolveTableSelectOptionColor(groupField, bucket.rawSelectValue);
    } else if (groupField.type === "checkbox") {
      color = bucket.checkboxValue ? "green" : "gray";
    } else {
      color = SERIES_PALETTE[paletteIndex % SERIES_PALETTE.length]!;
      paletteIndex += 1;
    }

    const share = positiveTotal > 0 ? Math.max(0, bucket.value) / positiveTotal : 0;
    const output: ChartBucket = {
      key: bucket.key,
      label: bucket.label,
      value: bucket.value,
      count: bucket.count,
      share,
      color,
    };
    if (bucket.isEmpty) output.isEmpty = true;
    if (bucket.isOther) output.isOther = true;
    return output;
  });

  const totalValue =
    layout.aggregation === "count"
      ? plottedRecords
      : layout.aggregation === "sum"
        ? normalizeZero(plottedSum)
        : plottedRecords > 0
          ? normalizeZero(plottedSum / plottedRecords)
          : 0;

  const values = buckets.map((bucket) => bucket.value);
  const maxValue = values.length > 0 ? Math.max(...values) : 0;
  const minValue = values.length > 0 ? Math.min(...values) : 0;

  return {
    buckets,
    totalRecords: records.length,
    plottedRecords,
    totalValue,
    maxValue,
    minValue,
    groupField,
    valueField,
  };
}
