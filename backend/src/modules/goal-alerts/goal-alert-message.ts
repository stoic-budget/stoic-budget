import { NotificationType } from '../../entities/notification.entity';
import { type GoalPaceProblem, isRemote } from '../goals/goal-pace';
import type { GoalPaceAssessment } from '../goals/goal-pace.service';
import type { NotificationParam, NotificationParams } from '../notifications/notification-params';

export const GOAL_ALERT_TYPES = {
  behind: NotificationType.GOAL_BEHIND,
  stalled: NotificationType.GOAL_STALLED,
  not_feasible: NotificationType.GOAL_NOT_FEASIBLE,
  overdue: NotificationType.GOAL_OVERDUE,
} as const satisfies Record<GoalPaceProblem, NotificationType>;

/** When the goal arrives, as the notification names it: "September 2027". */
function arrivalParam(plan: GoalPaceAssessment['plan']): NotificationParam {
  const { month } = plan.forecast;
  if (!month) return '';
  if (isRemote(plan)) return { kind: 'moreThanYears', years: 100 };
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { kind: 'taxPeriod', start: `${month}-01`, end: `${month}-${last}` };
}

/** Every figure is one the goal's plan card shows, in the plan's currency. */
export function goalAlertParams(
  name: string,
  { plan, fullMonths }: Pick<GoalPaceAssessment, 'plan' | 'fullMonths'>,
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
    free: money(plan.capacity.free),
    remaining: money(plan.remaining),
    months: fullMonths,
    dueDate: plan.targetDate ? { kind: 'date', value: plan.targetDate } : '',
    forecast: arrivalParam(plan),
    note: note ?? '',
  };
}
