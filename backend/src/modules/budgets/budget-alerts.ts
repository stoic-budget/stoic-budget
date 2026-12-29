import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Repository } from 'typeorm';
import { type Budget, BudgetPeriodType } from '../../entities/budget.entity';
import {
  NotificationCategory,
  NotificationSeverity,
  NotificationType,
} from '../../entities/notification.entity';
import type { BudgetExceededEvent } from '../notifications/events/notification-events';
import type { NotificationsService } from '../notifications/notifications.service';
import { claimBudgetAlert } from './budget-alert-claim';
import { alertFigures, EXCEEDED_KEYS, WARNING_KEYS } from './budget-alert-figures';
import { localDay } from './budget-period.util';

export interface BudgetAlertDeps {
  budgets: Repository<Budget>;
  notifications: NotificationsService;
  events?: EventEmitter2;
}

interface Measured {
  spentAmount: number | null;
  percentUsed: number | null;
  /** What `percentUsed` is a share of: the limit, plus any carry. Absent from callers that do not know it. */
  availableAmount?: number | null;
  /** What rollover carried in from earlier periods (negative for an overspend): `availableAmount` less the limit. */
  carriedAmount?: number | null;
}

/** A figure the alert can be judged on: with a row that has no rate, nothing is claimed or sent. */
interface KnownMeasured {
  spentAmount: number;
  percentUsed: number;
  availableAmount?: number | null;
  carriedAmount?: number | null;
}

function isKnown(measured: Measured): measured is KnownMeasured {
  return measured.spentAmount !== null && measured.percentUsed !== null;
}

interface Period {
  start: Date;
  end: Date;
}

/** A period with what was spent in it. */
export interface MeasuredPeriod {
  period: Period;
  measured: Measured;
}

/** What every budget alert carries; `periodStart` says which period it is about. */
function alertMeta(budget: Budget, measured: KnownMeasured, period: Period) {
  return {
    budgetId: budget.id,
    categoryId: budget.categoryId,
    categoryName: budget.category?.name,
    limitAmount: budget.limitAmount,
    spentAmount: measured.spentAmount,
    percentUsed: Math.round(measured.percentUsed),
    periodStart: localDay(period.start),
  };
}

/**
 * The current period's 80% and 100% alerts. Each is claimed by a conditional
 * write on the budget's flags, so two checks at once send it once.
 */
export async function alertCurrentPeriod(
  deps: BudgetAlertDeps,
  budget: Budget,
  measuredFigure: Measured,
  period: Period,
): Promise<void> {
  // Unknown is not 100%: no alert, and nothing is claimed, so the rate arriving later still fires it once.
  if (!isKnown(measuredFigure)) return;
  const measured = measuredFigure;
  const { workspaceId } = budget;
  const percentUsed = Math.round(measured.percentUsed);
  const { variant, params } = alertFigures(budget.currency, measured, Number(budget.limitAmount));
  const common = {
    workspaceId,
    category: NotificationCategory.WORKSPACE_ACTIVITY,
    // How much of how much, in which currency, and for which period: a percentage alone says none of it.
    messageParams: {
      budgetName: budget.name,
      percentUsed,
      ...params,
      period: {
        kind: 'periods' as const,
        items: [
          {
            start: localDay(period.start),
            end: localDay(period.end),
            days: budget.periodType === BudgetPeriodType.WEEKLY,
          },
        ],
      },
    },
    entityType: 'budget',
    entityId: budget.id,
    meta: alertMeta(budget, measured, period),
  };
  if (measured.percentUsed >= 100 && (await claimBudgetAlert(deps.budgets, budget.id, 100))) {
    await deps.notifications.createForWorkspaceMembers({
      ...common,
      type: NotificationType.BUDGET_EXCEEDED,
      severity: NotificationSeverity.ERROR,
      messageKey: EXCEEDED_KEYS[variant],
    });
    // Remembered with the closed periods' claims: the notification is deleted after 90
    // days, and a late row dated in this period must not tell it again then. After the
    // notice, so a failed claim can at worst repeat it, never lose it.
    await claimPeriods(deps.budgets, budget, [localDay(period.start)]);
    deps.events?.emit('budget.exceeded', {
      workspaceId,
      budgetId: budget.id,
      name: budget.name,
      categoryId: budget.categoryId ?? null,
      limitAmount: Number(budget.limitAmount),
      spentAmount: Number(measured.spentAmount),
      percentUsed,
      currency: budget.currency,
    } satisfies BudgetExceededEvent);
  } else if (measured.percentUsed >= 80 && (await claimBudgetAlert(deps.budgets, budget.id, 80))) {
    await deps.notifications.createForWorkspaceMembers({
      ...common,
      type: NotificationType.BUDGET_WARNING,
      severity: NotificationSeverity.WARN,
      messageKey: WARNING_KEYS[variant],
    });
  }
}

/**
 * Closed periods that rows confirmed only now pushed over: one notice per
 * budget naming them all ("April, May and June"), however many months a bulk
 * confirm spans. Only going over is worth telling after the fact; "80%" of a
 * month that is over asks nothing of anyone. The budget's flags belong to the
 * current period, so "once" is a claim per period: a check inserts the periods
 * into `budget_period_alerts` and names only the ones it inserted, so two
 * checks at once, in one backend or two, name a period once. A period told
 * by the alert sent while it was current is left out too (an alert from
 * before alerts named their period, by its send date). Each statement commits on its own: no
 * connection is held while the notice is written.
 */
export async function alertPastPeriods(
  deps: BudgetAlertDeps,
  budget: Budget,
  periods: MeasuredPeriod[],
): Promise<void> {
  const over = periods.filter(
    (period): period is MeasuredPeriod & { measured: KnownMeasured } =>
      isKnown(period.measured) && period.measured.percentUsed >= 100,
  );
  if (over.length === 0) return;
  const sent: Array<{ meta: Record<string, unknown> | null; created_at: Date }> =
    await deps.budgets.manager.query(
      "SELECT meta, created_at FROM notifications WHERE workspace_id = $1 AND entity_id = $2 AND type = $3 AND meta->'periodStarts' IS NULL",
      [budget.workspaceId, budget.id, NotificationType.BUDGET_EXCEEDED],
    );
  // An alert sent while the period was current names it, or (older ones) was sent within it.
  const toldWhileCurrent = (period: Period): boolean =>
    sent.some(({ meta, created_at }) => {
      if (typeof meta?.periodStart === 'string') return meta.periodStart === localDay(period.start);
      const day = localDay(new Date(created_at));
      return day >= localDay(period.start) && day <= localDay(period.end);
    });
  const candidates = over.filter(({ period }) => !toldWhileCurrent(period));
  if (candidates.length === 0) return;
  const won = await claimPeriods(
    deps.budgets,
    budget,
    candidates.map(({ period }) => localDay(period.start)),
  );
  await notifyPastPeriods(
    deps,
    budget,
    candidates.filter(({ period }) => won.has(localDay(period.start))),
  );
}

/** Claims these periods' alert; answers the period starts this call is the first to claim. */
async function claimPeriods(
  budgets: Repository<Budget>,
  budget: Budget,
  starts: string[],
): Promise<Set<string>> {
  const claimed: Array<{ period_start: string | Date }> = await budgets.manager.query(
    `INSERT INTO budget_period_alerts (budget_id, period_start, workspace_id)
       SELECT $1, unnest($2::date[]), $3
     ON CONFLICT DO NOTHING
     RETURNING period_start`,
    [budget.id, starts, budget.workspaceId],
  );
  return new Set(
    claimed.map(row =>
      typeof row.period_start === 'string' ? row.period_start : localDay(row.period_start),
    ),
  );
}

async function notifyPastPeriods(
  deps: BudgetAlertDeps,
  budget: Budget,
  fresh: Array<MeasuredPeriod & { measured: KnownMeasured }>,
): Promise<void> {
  if (fresh.length === 0) return;
  const days = (period: Period) => ({ start: localDay(period.start), end: localDay(period.end) });
  // "April", "Q3", "2025"; a week reads as its days, not as its month.
  const period = {
    kind: 'periods' as const,
    items: fresh.map(({ period }) => ({
      ...days(period),
      days: budget.periodType === BudgetPeriodType.WEEKLY,
    })),
  };
  // One period names its amounts as an alert at the time would have. Several in one
  // notice (a bulk confirm) are named by period: each has its own spending and limit,
  // which one sentence cannot hold apart. The budget's page has them.
  const [only] = fresh;
  const figures =
    fresh.length === 1
      ? alertFigures(budget.currency, only.measured, Number(budget.limitAmount))
      : null;
  await deps.notifications.createForWorkspaceMembers({
    workspaceId: budget.workspaceId,
    type: NotificationType.BUDGET_EXCEEDED,
    category: NotificationCategory.WORKSPACE_ACTIVITY,
    severity: NotificationSeverity.ERROR,
    messageKey: figures ? EXCEEDED_KEYS[figures.variant] : 'budget.exceeded.past',
    messageParams: figures
      ? {
          budgetName: budget.name,
          percentUsed: Math.round(only.measured.percentUsed),
          ...figures.params,
          period,
        }
      : { budgetName: budget.name, period },
    entityType: 'budget',
    entityId: budget.id,
    meta: {
      budgetId: budget.id,
      categoryId: budget.categoryId,
      categoryName: budget.category?.name,
      limitAmount: budget.limitAmount,
      periodStarts: fresh.map(({ period }) => localDay(period.start)),
      periods: fresh.map(({ period, measured }) => ({
        ...days(period),
        spentAmount: measured.spentAmount,
        percentUsed: Math.round(measured.percentUsed),
      })),
    },
  });
}
