import { roundToScale } from '../../common/utils/money.util';

type Money = { kind: 'money'; amount: number; currency: string };

/** Which wording an alert takes: no carry, money carried in, an overspend carried in, or nothing left. */
type Variant = 'plain' | 'carried_in' | 'overspent_in' | 'nothing_left';

export const EXCEEDED_KEYS = {
  plain: 'budget.exceeded',
  carried_in: 'budget.exceeded.carried_in',
  overspent_in: 'budget.exceeded.overspent_in',
  nothing_left: 'budget.exceeded.nothing_left',
} as const;

// Nothing left is never a warning: anything spent then is 100% (see percentOf).
export const WARNING_KEYS = {
  plain: 'budget.warning',
  carried_in: 'budget.warning.carried_in',
  overspent_in: 'budget.warning.overspent_in',
  nothing_left: 'budget.exceeded.nothing_left',
} as const;

/** What an alert reads off one period's figure: its spending and what rollover carried into it. */
export const measuredFromFigure = (figure: {
  spent: number | null;
  percentUsed: number | null;
  limit: number;
  available: number | null;
}) => ({
  spentAmount: figure.spent,
  percentUsed: figure.percentUsed,
  availableAmount: figure.available,
  carriedAmount: figure.available === null ? null : figure.available - figure.limit,
});

/**
 * The amounts a budget alert names. `limit` is the period's own limit: what
 * rollover carried in from earlier periods is named apart, never folded into
 * "its limit". When an overspend carried in left nothing to spend, there is no
 * share to give, so the alert says that and what was spent.
 */
export function alertFigures(
  currency: string,
  measured: { spentAmount: number; availableAmount?: number | null; carriedAmount?: number | null },
  limitAmount: number,
): { variant: Variant; params: Record<string, Money> } {
  const money = (amount: number): Money => ({ kind: 'money', amount, currency });
  const available = measured.availableAmount ?? limitAmount;
  const carried = roundToScale(measured.carriedAmount ?? 0);
  const limit = roundToScale(available - carried);
  const spent = money(measured.spentAmount);
  if (carried === 0) return { variant: 'plain', params: { spent, limit: money(limit) } };
  const named = { spent, limit: money(limit), carried: money(Math.abs(carried)) };
  if (available <= 0) return { variant: 'nothing_left', params: named };
  return {
    variant: carried > 0 ? 'carried_in' : 'overspent_in',
    params: { ...named, available: money(available) },
  };
}
