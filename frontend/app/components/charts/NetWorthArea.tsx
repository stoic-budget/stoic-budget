/*
 * Chart design adapted from Aurum by ZProger (https://github.com/ZProger/Aurum).
 * Reimplemented for Seneca; no Aurum source code was copied.
 */
'use client';

import type React from 'react';
import { useId } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartTooltipCard, type ChartTooltipRow } from './ChartParts';
import { computeYearTicks, formatDayLabel } from './chart-format';
import { CHART_MARGIN, CHART_TICK } from './chart-theme';

export interface NetWorthAreaPoint {
  /** YYYY-MM-DD */
  date: string;
  /** Null: a day with no exchange rate, drawn as a gap. */
  value: number | null;
}

export interface NetWorthAreaProps {
  points: NetWorthAreaPoint[];
  /** Growth reads as success, decline as danger. */
  positive: boolean | null;
  locale: string;
  formatValue: (value: number) => string;
  /**
   * Draws three faint value lines with these labels, so the shape has a scale.
   * Left out on small charts, where the line alone is enough.
   */
  formatTick?: (value: number) => string;
  /**
   * Points worth naming on the line (the lowest balance, the biggest drop): a dot and a short
   * label. `color` paints the dot (the line's own by default); `hollow` draws a ring instead,
   * so two kinds of point differ by shape as well as colour.
   */
  markers?: Array<{ date: string; label?: string; color?: string; hollow?: boolean }>;
  /** A dashed level across the chart, e.g. the lowest balance it reaches. */
  floor?: number;
  /** More tooltip lines for a day, e.g. what was paid on it. */
  describeDay?: (date: string) => ChartTooltipRow[];
  /** Start the value axis at zero, which is what puts a move in proportion. */
  zeroBaseline?: boolean;
  /**
   * When the line goes below zero: a thin line at zero, and the part under it in the
   * negative colour, the part above neutral. Nothing is drawn while it stays above.
   */
  markZero?: boolean;
  /** Year labels under the axis; a forecast of a few months leaves its lone "2027" out. */
  yearLabels?: boolean;
}

const MARKER_LABEL = { fontSize: 11, fill: 'var(--muted-foreground)' } as const;

/** Growth or decline; `null` is a calm line that leaves the colour to the figures around it. */
export function trendColor(positive: boolean | null): string {
  if (positive === null) {
    return 'var(--primary)';
  }
  return positive ? 'var(--money-up)' : 'var(--money-down)';
}

export function NetWorthArea({
  points,
  positive,
  locale,
  formatValue,
  formatTick,
  markers = [],
  floor,
  describeDay,
  zeroBaseline = false,
  markZero = false,
  yearLabels = true,
}: NetWorthAreaProps): React.JSX.Element {
  const gradientId = useId();
  const values = points.flatMap(point => (point.value === null ? [] : [point.value]));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const belowZero = markZero && low < 0;
  // The line's own box runs from its lowest to its highest value, so zero sits at this share of it.
  const zeroAt = high <= 0 ? 0 : high / (high - low);
  // A flat line has a box with no height, and a gradient paints nothing on it: one colour then.
  const split = belowZero && high > low;
  const color = split
    ? `url(#${gradientId})`
    : belowZero
      ? 'var(--money-down)'
      : trendColor(positive);
  // A dot or a dashed level is too thin for the gradient to paint: it takes the colour at its value.
  const colorAt = (value: number) =>
    belowZero ? (value < 0 ? 'var(--money-down)' : 'var(--primary)') : color;
  const yearTicks = yearLabels ? computeYearTicks(points.map(point => point.date)) : [];
  const valueOn = new Map(points.map(point => [point.date, point.value]));
  // With a value scale the year boundaries become thin vertical lines; a year
  // label hanging alone under the axis read as a stray caption.
  const scaled = Boolean(formatTick);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={points} margin={CHART_MARGIN}>
        {split && (
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset={zeroAt} stopColor="var(--primary)" />
              <stop offset={zeroAt} stopColor="var(--money-down)" />
            </linearGradient>
          </defs>
        )}
        {formatTick && (
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
        )}
        <YAxis
          hide={!formatTick}
          domain={zeroBaseline ? [0, 'auto'] : ['auto', 'auto']}
          tickCount={3}
          tickFormatter={formatTick}
          axisLine={false}
          tickLine={false}
          tick={CHART_TICK}
          width={formatTick ? 64 : 0}
        />
        {scaled ? (
          <XAxis dataKey="date" hide />
        ) : (
          yearTicks.length > 0 && (
            <XAxis
              dataKey="date"
              ticks={yearTicks}
              tickFormatter={(key: string) => key.slice(0, 4)}
              axisLine={false}
              tickLine={false}
              tick={CHART_TICK}
              interval="preserveStartEnd"
            />
          )
        )}
        <Tooltip
          cursor={{ stroke: 'var(--border)', strokeWidth: 1 }}
          content={({ active, payload }) => {
            const point = payload?.[0]?.payload as NetWorthAreaPoint | undefined;
            if (!(active && point)) {
              return null;
            }
            return (
              <ChartTooltipCard
                title={formatDayLabel(point.date, locale)}
                rows={[
                  { value: point.value === null ? '—' : formatValue(point.value), tone: 'strong' },
                  ...(describeDay?.(point.date) ?? []),
                ]}
              />
            );
          }}
        />
        <Area
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={1.5}
          // Flat and faint: a gradient gave the area a weight the figure above it should have.
          fill={color}
          fillOpacity={0.08}
          isAnimationActive={false}
          activeDot={{ r: 4, strokeWidth: 0 }}
        />
        {scaled &&
          yearTicks.map(date => (
            <ReferenceLine
              key={date}
              x={date}
              stroke="var(--border)"
              label={{ value: date.slice(0, 4), position: 'insideTopLeft', ...MARKER_LABEL }}
            />
          ))}
        {belowZero && <ReferenceLine y={0} stroke="var(--border)" strokeWidth={1} />}
        {floor !== undefined && (
          <ReferenceLine
            y={floor}
            // A level outside the line's range (an average price far from today's) still shows.
            ifOverflow="extendDomain"
            stroke={colorAt(floor)}
            strokeOpacity={0.5}
            strokeDasharray="4 4"
          />
        )}
        {markers.map((marker, index) => {
          const value = valueOn.get(marker.date);
          const dot = marker.color ?? colorAt(value ?? 0);
          return value === undefined || value === null ? null : (
            <ReferenceDot
              key={`${marker.date}-${index}`}
              x={marker.date}
              y={value}
              r={3.5}
              fill={marker.hollow ? 'var(--card-bg)' : dot}
              stroke={marker.hollow ? dot : 'var(--card-bg)'}
              strokeWidth={1.5}
              label={
                marker.label
                  ? { value: marker.label, position: 'bottom', ...MARKER_LABEL }
                  : undefined
              }
            />
          );
        })}
      </AreaChart>
    </ResponsiveContainer>
  );
}
