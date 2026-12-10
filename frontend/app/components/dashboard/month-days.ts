import type { DashboardData } from '@/app/hooks/useDashboard';

type Day = DashboardData['cashFlow'][number];

/** The month so far: days after today carry nothing yet and would thin every average. */
export function elapsedDays(data: DashboardData): Day[] {
  // The reader's calendar day: in UTC it is still yesterday for a while after midnight east of it.
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return data.cashFlow.filter(point => point.date <= today);
}

export function biggestDay(
  days: Day[],
  pick: (point: Day) => number,
): { date: string; amount: number } | null {
  let best: { date: string; amount: number } | null = null;
  for (const point of days) {
    const amount = pick(point);
    if (amount > 0 && (!best || amount > best.amount)) {
      best = { date: point.date, amount };
    }
  }
  return best;
}

/** Each day's total since the month began: the last one is the month's figure. */
export function runningTotals(
  days: Day[],
  pick: (point: Day) => number,
): Array<{ date: string; total: number }> {
  let total = 0;
  return days.map(point => {
    total += pick(point);
    return { date: point.date, total };
  });
}
