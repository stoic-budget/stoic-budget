import type {
  DashboardCommitmentDay,
  DashboardCommitmentItem,
  DashboardCommitmentsResponse,
} from '../../contracts';
import { dateKey } from './trend-days';

/** Walks the horizon day by day, draining the opening balance as commitments fall due. */
export function buildRunway(
  items: DashboardCommitmentItem[],
  openingBalance: number,
  today: Date,
  horizonDays: number,
): Pick<
  DashboardCommitmentsResponse,
  'days' | 'totalCommitted' | 'lowestBalance' | 'lowestBalanceDate' | 'shortfallDate'
> {
  const outflowByDate = new Map<string, number>();
  for (const item of items) {
    outflowByDate.set(item.date, (outflowByDate.get(item.date) ?? 0) + item.amount);
  }

  const days: DashboardCommitmentDay[] = [];
  let balance = openingBalance;
  let totalCommitted = 0;
  let lowestBalance = openingBalance;
  let lowestBalanceDate = dateKey(today);
  let shortfallDate: string | null = null;

  for (let offset = 0; offset < horizonDays; offset += 1) {
    const cursor = new Date(today);
    cursor.setDate(cursor.getDate() + offset);
    const date = dateKey(cursor);
    const outflow = outflowByDate.get(date) ?? 0;

    totalCommitted += outflow;
    balance -= outflow;

    if (balance < lowestBalance) {
      lowestBalance = balance;
      lowestBalanceDate = date;
    }
    if (shortfallDate === null && balance < 0) {
      shortfallDate = date;
    }

    days.push({ date, outflow, balance });
  }

  return { days, totalCommitted, lowestBalance, lowestBalanceDate, shortfallDate };
}

/** Postgres `date` columns arrive as 'YYYY-MM-DD' strings; parse them in local time. */
export function parseDateOnly(value: Date | string | null): Date | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    const copy = new Date(value);
    copy.setHours(0, 0, 0, 0);
    return Number.isNaN(copy.getTime()) ? null : copy;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!match) {
    return null;
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}
