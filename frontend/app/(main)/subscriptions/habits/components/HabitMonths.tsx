'use client';

import { usePrivacyMode } from '@/app/lib/privacy-mode';

/**
 * Twelve months of one habit as quiet bars, the latest on the right in sage.
 * A month without a purchase is a thin line, so a gap reads as a gap.
 */
export function HabitMonths({
  months,
  label,
  format,
}: {
  months: ReadonlyArray<{ month: string; amount: number | null }>;
  label: string;
  format: (amount: number) => string;
}) {
  const privacy = usePrivacyMode();
  const height = 40;
  const gap = 4;
  const width = 12 * 14 + 11 * gap;
  const top = Math.max(...months.map(month => month.amount ?? 0), 0);
  const barWidth = (width - gap * (months.length - 1)) / Math.max(months.length, 1);
  return (
    <svg
      className="seneca-habit__months"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      {months.map((month, index) => {
        // A month with a row in a currency without a rate is unknown: a thin line, a dash.
        const barHeight =
          top > 0 && month.amount !== null ? Math.max((month.amount / top) * height, 2) : 2;
        const last = index === months.length - 1;
        return (
          <rect
            key={month.month}
            x={index * (barWidth + gap)}
            y={height - barHeight}
            width={barWidth}
            height={barHeight}
            rx={2}
            className={
              month.amount === 0 || month.amount === null
                ? 'seneca-habit__bar seneca-habit__bar--empty'
                : last
                  ? 'seneca-habit__bar seneca-habit__bar--now'
                  : 'seneca-habit__bar'
            }
          >
            {/* In privacy mode the bar keeps its month and hides the figure. */}
            <title>
              {privacy
                ? month.month
                : `${month.month}: ${month.amount === null ? '—' : format(month.amount)}`}
            </title>
          </rect>
        );
      })}
    </svg>
  );
}
