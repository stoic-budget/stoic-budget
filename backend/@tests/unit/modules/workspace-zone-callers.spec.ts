import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { StoicLedgerService } from '@/modules/budgets/stoic/stoic-ledger.service';
import { GoalFlowService } from '@/modules/goals/goal-flow.service';
import { GoalPlanService } from '@/modules/goals/goal-plan.service';
import { DashboardService } from '@/modules/dashboard/dashboard.service';
import { workspaceMoney } from '@/modules/insights/analyzers/workspace-money';
import { StoicBehaviorService } from '@/modules/insights/stoic/stoic-behavior.service';
import { SpendFlowService } from '@/modules/reports/spend-flow.service';
import { TemplateReportRowsLoader } from '@/modules/reports/template-report-rows.loader';
import { HabitsService } from '@/modules/habits/habits.service';
import { PayeePeersService } from '@/modules/payees/payee-peers.service';
import { PayeesOverviewService } from '@/modules/payees/payees-overview.service';
import { TagSummaryService } from '@/modules/tags/tag-summary.service';

/**
 * One instant, two calendars: 11:00 UTC on 31 March is already 1 April in Kiritimati (UTC+14), so a
 * service that reads "today" from the server shows March and one that reads the workspace shows April.
 */
const INSTANT = new Date('2026-03-31T11:00:00Z');
const KIRITIMATI = { timeZone: 'Pacific/Kiritimati' };

type Params = Record<string, unknown>;

/** A query builder that answers every call with itself and every read with no rows, noting its parameters. */
function emptyQuery(seen: Params[], rows: unknown[] = []) {
  const query: unknown = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'then') return undefined;
        if (typeof name === 'string' && /^get(Raw)?(Many|One|Count)$/.test(name)) {
          return async () => (name.endsWith('Many') ? rows : null);
        }
        return (...args: unknown[]) => {
          for (const arg of args) if (arg && typeof arg === 'object') seen.push(arg as Params);
          return query;
        };
      },
    },
  );
  return query;
}

/** A repository whose manager hands out the workspace repository, answering with `settings`. */
function repository(settings: Record<string, unknown> | null, seen: Params[] = []) {
  return {
    createQueryBuilder: () => emptyQuery(seen),
    find: async () => [],
    findOne: async () => null,
    manager: { getRepository: () => ({ findOne: async () => ({ settings, owner: null }) }) },
  };
}

const exchangeRates = (timeZone = 'UTC') => ({
  getRateOrNull: async () => 1,
  workspaceCurrency: async () => 'USD',
  workspaceTimeZone: async () => timeZone,
});

const workspaceCurrency = { resolve: async () => 'USD' };

beforeEach(() => {
  resetWorkspaceZoneCache();
  vi.useFakeTimers().setSystemTime(INSTANT);
});
afterEach(() => vi.useRealTimers());

describe('habits', () => {
  /** The last day the habit queries read: the end of the month shown by default. */
  async function monthEndRead(settings: Record<string, unknown> | null) {
    const seen: Params[] = [];
    const tags = repository(settings, seen);
    tags.find = async () => [{ id: 'tag-1', name: 'Coffee', icon: 'x' }] as never[];
    const service = new HabitsService(
      tags as never,
      repository(settings, seen) as never,
      repository(settings, seen) as never,
      exchangeRates() as never,
      workspaceCurrency as never,
    );
    await service.list('ws-1', 'member-1');
    return seen.map(params => params.to).find(Boolean);
  }

  it('shows the month it is on the workspace calendar', async () => {
    expect(await monthEndRead(KIRITIMATI)).toBe('2026-04-30');
  });

  it('shows the UTC month without a zone', async () => {
    expect(await monthEndRead(null)).toBe('2026-03-31');
  });
});

const classification = { categoriesForPayees: async () => new Map() };

describe('payees', () => {
  /** The newest month listed, whichever end the service puts it at. */
  const lastMonth = (months: Array<string | { month: string }>) =>
    months.map(entry => (typeof entry === 'string' ? entry : entry.month)).sort().at(-1);

  async function overviewMonths(settings: Record<string, unknown> | null) {
    const payees = repository(settings);
    const service = new PayeesOverviewService(
      payees as never,
      repository(settings) as never,
      repository(settings) as never,
      classification as never,
      exchangeRates() as never,
      workspaceCurrency as never,
    );
    return (await service.overview('ws-1', {} as never, null)).months;
  }

  async function peerMonths(settings: Record<string, unknown> | null) {
    const payees = repository(settings);
    payees.findOne = async () => ({ id: 'payee-1', name: 'ACME Store' }) as never;
    const service = new PayeePeersService(
      payees as never,
      repository(settings) as never,
      repository(settings) as never,
      classification as never,
      exchangeRates() as never,
      workspaceCurrency as never,
    );
    return (await service.peers('ws-1', 'payee-1', null)).months;
  }

  it('the payees list ends on the workspace month', async () => {
    expect(lastMonth(await overviewMonths(KIRITIMATI))).toBe('2026-04');
    expect(lastMonth(await overviewMonths(null))).toBe('2026-03');
  });

  it('the payee comparison ends on the workspace month', async () => {
    expect(lastMonth(await peerMonths(KIRITIMATI))).toBe('2026-04');
    expect(lastMonth(await peerMonths(null))).toBe('2026-03');
  });
});

describe('tag summary', () => {
  async function daysSinceLast(settings: Record<string, unknown> | null) {
    const tags = repository(settings);
    tags.findOne = async () => ({ id: 'tag-1', name: 'Coffee', kind: 'tag' }) as never;
    const used = { day: '2026-03-31', type: 'expense', currency: 'USD', amount: '4', count: '1', purchases: '1' };
    const transactions = repository(settings);
    transactions.createQueryBuilder = () => emptyQuery([], [used]) as never;
    const service = new TagSummaryService(
      tags as never,
      transactions as never,
      exchangeRates() as never,
      workspaceCurrency as never,
    );
    return (await service.summary('ws-1', 'tag-1', null)).daysSinceLast;
  }

  it('counts the days since the last use on the workspace calendar', async () => {
    expect(await daysSinceLast(KIRITIMATI)).toBe(1);
    expect(await daysSinceLast(null)).toBe(0);
  });
});

/** A workspace repository that also answers the currency read, with the zone behind its manager. */
const workspaceRepo = (settings: Record<string, unknown> | null) => ({
  ...repository(settings),
  findOne: async () => ({ id: 'ws-1', currency: 'USD', settings, owner: null }),
});

const goal = {
  id: 'goal-1',
  name: 'Trip',
  targetAmount: 1000,
  currency: 'USD',
  // Counting the month it is in, 2026-05 is two months away from April and three from March.
  targetDate: '2026-05-15',
  createdAt: new Date('2025-01-01T00:00:00Z'),
};

describe('goals and the budget ledger', () => {
  const goals = () => ({ ...repository(null), findOne: async () => goal });
  const progress = {
    progress: async () => new Map([['goal-1', { amount: 0, account: null, since: null }]]),
    movedBetween: async () => new Map([['goal-1', 0]]),
  };

  async function planMonthsLeft(settings: Record<string, unknown> | null) {
    const service = new GoalPlanService(
      goals() as never,
      repository(settings) as never,
      repository(settings) as never,
      workspaceRepo(settings) as never,
      { estimatedTotal: async () => 0 } as never,
      exchangeRates() as never,
      progress as never,
    );
    return (await service.getPlan('goal-1', 'ws-1')).monthsLeft;
  }

  async function flowMonth(settings: Record<string, unknown> | null) {
    const service = new GoalFlowService(
      goals() as never,
      progress as never,
      repository(settings) as never,
      repository(settings) as never,
      repository(settings) as never,
      workspaceRepo(settings) as never,
      { findAll: async () => [] } as never,
      exchangeRates() as never,
    );
    return (await service.getFlow('goal-1', 'ws-1', undefined)).month;
  }

  async function ledgerCurrentMonth(settings: Record<string, unknown> | null) {
    const service = new StoicLedgerService(
      repository(settings) as never,
      repository(settings) as never,
      repository(settings) as never,
      workspaceRepo(settings) as never,
      exchangeRates() as never,
    );
    return (await service.monthlyBalance('ws-1', 1)).months[0].month;
  }

  it('the goal plan counts the months left from the workspace month', async () => {
    expect(await planMonthsLeft(KIRITIMATI)).toBe(2);
    expect(await planMonthsLeft(null)).toBe(3);
  });

  it('the goal flow opens on the workspace month', async () => {
    expect(await flowMonth(KIRITIMATI)).toBe('2026-04');
    expect(await flowMonth(null)).toBe('2026-03');
  });

  it('the budget ledger lists the workspace month first', async () => {
    expect(await ledgerCurrentMonth(KIRITIMATI)).toBe('2026-04');
    expect(await ledgerCurrentMonth(null)).toBe('2026-03');
  });
});

/**
 * A row with no day is priced at "today": the day the rate is looked up for is the workspace's.
 * `lookups` records every (from, to, day) the converter asks the rates service for.
 */
function ratesAsking(timeZone: string) {
  const lookups: string[] = [];
  return {
    lookups,
    rates: {
      ...exchangeRates(timeZone),
      getRateOrNull: async (...args: unknown[]) => {
        lookups.push(args.map(String).join('|'));
        return 2;
      },
    },
  };
}

const dayless = [{ currency: 'EUR', day: undefined as never }];

describe('the day a row with no day is priced at', () => {
  it('the dashboard follows the workspace zone', async () => {
    const { rates, lookups } = ratesAsking('Pacific/Kiritimati');
    const service = Object.create(DashboardService.prototype) as DashboardService;
    Object.assign(service, { exchangeRatesService: rates });
    await service.dayConverter('USD', dayless, 'ws-1');
    expect(lookups.join()).toContain('2026-04-01');
    expect(lookups.join()).not.toContain('2026-03-31');
  });

  it('the spend flow follows the workspace zone', async () => {
    const { rates, lookups } = ratesAsking('Pacific/Kiritimati');
    const service = Object.create(SpendFlowService.prototype) as never as {
      dayConverter: (rows: unknown, currency: string, workspaceId: string) => Promise<unknown>;
    };
    Object.assign(service, { exchangeRatesService: rates });
    await service.dayConverter([{ currency: 'EUR', day: undefined }], 'USD', 'ws-1');
    expect(lookups.join()).toContain('2026-04-01');
    expect(lookups.join()).not.toContain('2026-03-31');
  });

  it('the report rows loader follows the workspace zone', async () => {
    const { rates, lookups } = ratesAsking('Pacific/Kiritimati');
    const loader = Object.create(TemplateReportRowsLoader.prototype) as TemplateReportRowsLoader;
    Object.assign(loader, {
      exchangeRatesService: rates,
      workspaceRepository: { findOne: async () => ({ currency: 'USD' }) },
    });
    await loader.dayConverter('ws-1', dayless);
    expect(lookups.join()).toContain('2026-04-01');
    expect(lookups.join()).not.toContain('2026-03-31');
  });

  it('the insight money follows the workspace zone', async () => {
    const { rates, lookups } = ratesAsking('Pacific/Kiritimati');
    await workspaceMoney(
      { findOne: async () => ({ currency: 'USD' }) } as never,
      rates as never,
      'ws-1',
      [{ currency: 'EUR' }],
    );
    expect(lookups.join()).toContain('2026-04-01');
    expect(lookups.join()).not.toContain('2026-03-31');
  });

  it('the spending behaviour follows the workspace zone', async () => {
    const { rates, lookups } = ratesAsking('Pacific/Kiritimati');
    const row = { currency: 'EUR', total: '5', count: '1', name: 'ACME Store' };
    const transactions = { createQueryBuilder: () => emptyQuery([], [row]) };
    const service = new StoicBehaviorService(
      transactions as never,
      { find: async () => [] } as never,
      rates as never,
    );
    await service.load('ws-1', 'USD', new Date(2026, 2, 1));
    expect(lookups.join()).toContain('2026-04-01');
    expect(lookups.join()).not.toContain('2026-03-31');
  });
});
