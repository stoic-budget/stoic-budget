import type { DashboardData } from '@/app/hooks/useDashboard';
import { type KnownFlowDay, knownFlow } from '@/app/lib/known-flow';

/** The month so far: days after today carry nothing yet and would thin every average. */
export function elapsedDays(data: DashboardData): KnownFlowDay[] {
  // The reader's calendar day: in UTC it is still yesterday for a while after midnight east of it.
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return knownFlow(data.cashFlow).filter(point => point.date <= today);
}

export function biggestDay(
  days: KnownFlowDay[],
  pick: (point: KnownFlowDay) => number,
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
