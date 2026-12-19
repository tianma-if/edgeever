import { useId, useMemo } from "react";
import type { TableFieldType } from "@edgeever/shared";
import {
  computeChartYAxis,
  formatChartAxisValue,
  formatChartNumber,
  type ChartBucket,
} from "@/lib/table-chart";
import {
  CHART_COLOR_CLASSES,
  buildDonutArcPath,
  buildRoundedBarPath,
  computeAxisLabelStep,
  formatSharePercent,
  resolveBucketColor,
  truncateLabel,
} from "./chart-helpers";

export function BarChartCanvas({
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

export function LineChartCanvas({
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
        const y = padTop + ((yAxis.max - bucket.value) / domainSpan) * plotHeight;
        return { bucket, x, y, index };
      }),
    [buckets, plotWidth, horizontalInset, usableWidth, yAxis.max, domainSpan, plotHeight],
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

export function DonutChartCanvas({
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
