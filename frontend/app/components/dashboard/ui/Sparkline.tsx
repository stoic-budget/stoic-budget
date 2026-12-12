import type React from 'react';

export interface SparklineProps {
  points: number[];
  color?: string;
  fill?: boolean;
  h?: number;
  w?: number;
}

// A bend's slope: level at a peak or a trough, so the curve never runs past a real value.
function slope(before: number, after: number): number {
  return before * after > 0 ? (2 * before * after) / (before + after) : 0;
}

/** How far down a value sits, in the box's own units. */
export function pointHeight(
  value: number,
  { min, range, h }: { min: number; range: number; h: number },
): number {
  const pad = 2;
  return range === 0 ? h / 2 : pad + (1 - (value - min) / range) * (h - pad * 2);
}

// Keeps the stroke inside the box so neither edge clips it; a flat series sits mid-height.
function linePath(points: number[], w: number, h: number): string {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const range = max - min;
  const step = w / (points.length - 1);
  const ys = points.map(p => pointHeight(p, { min, range, h }));
  const rise = ys.slice(1).map((next, i) => next - ys[i]);
  const bend = ys.map((_, i) => slope(rise[i - 1] ?? rise[i], rise[i] ?? rise[i - 1]));
  const curves = rise.map((_, i) => {
    const from = `${i * step + step / 3} ${ys[i] + bend[i] / 3}`;
    const to = `${(i + 1) * step - step / 3} ${ys[i + 1] - bend[i + 1] / 3}`;
    return `C ${from}, ${to}, ${(i + 1) * step} ${ys[i + 1]}`;
  });
  return [`M 0 ${ys[0]}`, ...curves].join(' ');
}

/**
 * Tiny inline SVG line used inside KPI cards. Renders nothing for fewer than two
 * points. Defaults to `currentColor` so the theme decides the hue via CSS and
 * server and client markup stay identical.
 */
export function Sparkline({
  points,
  color = 'currentColor',
  fill = true,
  h = 38,
  w = 120,
}: SparklineProps): React.JSX.Element | null {
  if (points.length < 2) {
    return null;
  }
  const flat = Math.max(...points) === Math.min(...points);
  const d = linePath(points, w, h);
  const fillD = `${d} L ${w} ${h} L 0 ${h} Z`;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width="100%"
      height={h}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {/* A flat series gets no fill: under a mid-height line it is only a murky band. */}
      {fill && !flat && <path d={fillD} fill={color} opacity="0.08" />}
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        // The box stretches to the tile's width; the line keeps its 1.5px whatever the stretch.
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
