import type { GoalPlanResponse } from '../../contracts';
import { NotificationType } from '../../entities/notification.entity';
import type { GoalPaceProblem } from '../goals/goal-pace';
import type { NotificationParam, NotificationParams } from '../notifications/notification-params';

export const GOAL_ALERT_TYPES = {
  behind: NotificationType.GOAL_BEHIND,
  stalled: NotificationType.GOAL_STALLED,
  not_feasible: NotificationType.GOAL_NOT_FEASIBLE,
  overdue: NotificationType.GOAL_OVERDUE,
} as const satisfies Record<GoalPaceProblem, NotificationType>;

/** A month as the notification names it: "September 2027". */
function monthParam(month: string): NotificationParam {
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { kind: 'taxPeriod', start: `${month}-01`, end: `${month}-${last}` };
}

/** Every figure is one the goal's plan card shows, in the plan's currency. */
export function goalAlertParams(
  name: string,
  plan: GoalPlanResponse,
  note: NotificationParam | null,
): NotificationParams {
  const money = (amount: number | null): NotificationParam => ({
    kind: 'money',
    amount: amount ?? 0,
    currency: plan.currency,
  });
  return {
    goal: name,
    pace: money(plan.pace.perMonth),
    required: money(plan.requiredPerMonth),
    // Budgets above the income leave nothing free; "−200 free" would only puzzle.
    free: money(Math.max(plan.capacity.free ?? 0, 0)),
    remaining: money(plan.remaining),
    months: plan.pace.monthsObserved,
    dueDate: plan.targetDate ? { kind: 'date', value: plan.targetDate } : '',
    forecast: plan.forecast.month ? monthParam(plan.forecast.month) : '',
    note: note ?? '',
  };
}
