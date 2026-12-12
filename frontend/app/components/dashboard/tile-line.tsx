import { PrivateAmount } from '@/app/components/ui/private-amount';
import { runningTotals } from './month-days';

/** The tile's line: the figure as it built up, with each day under the pointer. */
export function tileLine<Day extends { date: string }>(
  days: Day[],
  pick: (point: Day) => number,
  format: (value: number) => string,
  formatDay: (date: string) => string,
) {
  const totals = runningTotals(days, pick);
  return {
    points: totals.map(day => day.total),
    hints: totals.map(day => (
      <>
        {formatDay(day.date)} · <PrivateAmount>{format(day.total)}</PrivateAmount>
      </>
    )),
  };
}
