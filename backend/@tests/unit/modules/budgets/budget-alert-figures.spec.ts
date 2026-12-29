import type { Budget } from '@/entities/budget.entity';
import { measuredFromFigure } from '@/modules/budgets/budget-alert-figures';
import { alertCurrentPeriod, alertPastPeriods } from '@/modules/budgets/budget-alerts';
import {
  NOTIFICATION_TRANSLATIONS,
  renderNotification,
} from '@/modules/notifications/notification-translations';

// A rollover budget whose limit is €200.00 a month, alerting for December.
const budget = {
  id: 'b-1',
  workspaceId: 'w-1',
  name: 'Example Groceries',
  categoryId: 'c-1',
  limitAmount: '200',
  currency: 'EUR',
  periodType: 'monthly',
} as unknown as Budget;
const period = { start: new Date(2026, 11, 1), end: new Date(2026, 11, 31) };
const now = new Date(2026, 11, 20);

async function alertFor(measured: Parameters<typeof alertCurrentPeriod>[2]) {
  const create = vi.fn();
  await alertCurrentPeriod(
    {
      budgets: {
        update: vi.fn().mockResolvedValue({ affected: 1 }),
        // The alerted period is claimed once the notice is written.
        manager: { query: vi.fn().mockResolvedValue([]) },
      } as never,
      notifications: { createForWorkspaceMembers: create } as never,
    },
    budget,
    measured,
    period,
  );
  const [payload] = create.mock.calls[0];
  const { message } = renderNotification('en', payload.messageKey, payload.messageParams, now);
  return { key: payload.messageKey, params: payload.messageParams, message };
}

describe('budget alert figures', () => {
  it('names its limit as the limit when nothing was carried in', async () => {
    const alert = await alertFor({
      spentAmount: 434,
      percentUsed: 217,
      availableAmount: 200,
      carriedAmount: 0,
    });
    expect(alert.message).toBe(
      'Budget "Example Groceries" is over its limit for December: €434.00 spent of its €200.00 limit (217%)',
    );
  });

  it('names the limit and the carry apart when money was carried in, never "limit + carry" as its limit', async () => {
    const alert = await alertFor({
      spentAmount: 260,
      percentUsed: 104,
      availableAmount: 250,
      carriedAmount: 50,
    });
    expect(alert.key).toBe('budget.exceeded.carried_in');
    expect(alert.params).toMatchObject({
      available: { amount: 250 },
      limit: { amount: 200 },
      carried: { amount: 50 },
    });
    expect(alert.message).toBe(
      'Budget "Example Groceries" is over for December: €260.00 spent of €250.00 available, 104% (€200.00 limit + €50.00 carried over from earlier periods)',
    );
  });

  it('names an overspend carried in as such, at 80% too', async () => {
    const alert = await alertFor({
      spentAmount: 130,
      percentUsed: 86.67,
      availableAmount: 150,
      carriedAmount: -50,
    });
    expect(alert.key).toBe('budget.warning.overspent_in');
    expect(alert.message).toBe(
      'Budget "Example Groceries" has reached 87% of what it has for December: €130.00 spent of €150.00 available (€200.00 limit − €50.00 overspent in earlier periods)',
    );
  });

  it('says nothing was left, with no percentage and no negative limit, when an overspend used it all', async () => {
    for (const [available, carried] of [
      [-50, -250],
      [0, -200],
    ]) {
      const alert = await alertFor({
        spentAmount: 30,
        percentUsed: 100,
        availableAmount: available,
        carriedAmount: carried,
      });
      expect(alert.key).toBe('budget.exceeded.nothing_left');
      expect(alert.message).toBe(
        `Budget "Example Groceries" had nothing left to spend for December: €${Math.abs(carried)}.00 overspent in earlier periods was carried in and used up its €200.00 limit. Spent: €30.00`,
      );
      expect(alert.message).not.toMatch(/%|-€/);
    }
  });

  it('has every wording in every language, with each amount in it', () => {
    const params = {
      budgetName: 'Example Groceries',
      percentUsed: 104,
      spent: { kind: 'money', amount: 260, currency: 'EUR' },
      available: { kind: 'money', amount: 250, currency: 'EUR' },
      limit: { kind: 'money', amount: 200, currency: 'EUR' },
      carried: { kind: 'money', amount: 50, currency: 'EUR' },
      period: { kind: 'periods', items: [{ start: '2026-12-01', end: '2026-12-31' }] },
    } as const;
    const keys = [
      ['budget.exceeded.carried_in', ['260', '250', '200', '50', '104']],
      ['budget.exceeded.overspent_in', ['260', '250', '200', '50', '104']],
      ['budget.warning.carried_in', ['260', '250', '200', '50', '104']],
      ['budget.warning.overspent_in', ['260', '250', '200', '50', '104']],
      ['budget.exceeded.nothing_left', ['260', '200', '50']],
      // Several past periods in one notice: named by period, no figure left half-printed.
      ['budget.exceeded.past', []],
    ] as const;
    for (const locale of Object.keys(NOTIFICATION_TRANSLATIONS)) {
      for (const [key, figures] of keys) {
        // The past notice is sent with its name and periods only.
        const sent =
          key === 'budget.exceeded.past' ? { budgetName: params.budgetName, period: params.period } : params;
        const { message } = renderNotification(locale, key, sent, now);
        expect(message, `${locale} ${key}`).not.toMatch(/[{}]|\(\s*%?\s*\)/);
        for (const figure of figures) expect(message, `${locale} ${key}`).toContain(figure);
      }
    }
  });
});

describe('measuredFromFigure', () => {
  it('reads what rollover carried in off a period figure, for the alerts of posted rows', async () => {
    const measured = measuredFromFigure({ spent: 260, percentUsed: 104, limit: 200, available: 250 });
    expect(measured).toEqual({
      spentAmount: 260,
      percentUsed: 104,
      availableAmount: 250,
      carriedAmount: 50,
    });
    expect((await alertFor(measured)).params.limit).toEqual({ kind: 'money', amount: 200, currency: 'EUR' });
  });

  it('knows no carry when an earlier period had no rate', () => {
    expect(
      measuredFromFigure({ spent: 10, percentUsed: null, limit: 200, available: null }).carriedAmount,
    ).toBeNull();
  });
});

describe('a past period pushed over its limit', () => {
  it('names the limit and the carry apart too, when it is the one period told', async () => {
    const create = vi.fn();
    const november = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30) };
    const query = vi.fn(async (sql: string) =>
      sql.includes('INSERT INTO budget_period_alerts') ? [{ period_start: '2026-11-01' }] : [],
    );
    await alertPastPeriods(
      { budgets: { manager: { query } } as never, notifications: { createForWorkspaceMembers: create } as never },
      budget,
      [
        {
          period: november,
          measured: { spentAmount: 260, percentUsed: 104, availableAmount: 250, carriedAmount: 50 },
        },
      ],
    );

    const [payload] = create.mock.calls[0];
    expect(payload.messageKey).toBe('budget.exceeded.carried_in');
    expect(renderNotification('en', payload.messageKey, payload.messageParams, now).message).toBe(
      'Budget "Example Groceries" is over for November: €260.00 spent of €250.00 available, 104% (€200.00 limit + €50.00 carried over from earlier periods)',
    );
  });
});

