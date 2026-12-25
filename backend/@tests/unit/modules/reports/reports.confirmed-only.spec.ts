import { ReportsService } from '@/modules/reports/reports.service';
import { buildReportsService } from './helpers/build-reports-service';

/**
 * What a report counts: confirmed rows that are not suspected duplicates, not
 * transfers between the user's own accounts and not on a trashed statement.
 * Every query a report method builds over transactions carries all four.
 */

const CONFIRMED = 'transaction.isVerified = true';
/** The check on the expense a repayment pays back: it carries the expense's own conditions. */
const REPAID = /repaid_expense/;
const MIRROR = /transfer_pair_source = 'mirror'/;
const COUNTABLE: Array<[string, (sql: string) => boolean]> = [
  ['confirmed', sql => sql === CONFIRMED],
  ['not a duplicate', sql => sql === 'transaction.isDuplicate = false'],
  ['not a transfer', sql => sql === 'transaction.transferPairId IS NULL'],
  // A transfer mirror's own clause also reads the trash, for its leg's stand-in (#2029).
  ['not on a trashed statement', sql => !REPAID.test(sql) && !MIRROR.test(sql) && /deleted_at IS NOT NULL/.test(sql)],
];

/**
 * What an income or spending figure adds on top: no failed statement, crypto
 * only when it settles a bill, the person counts it (no transfer leg) or it pays
 * back an expense, and money paid back only while the expense it pays back counts.
 */
const FLOWS: Array<[string, (sql: string) => boolean]> = [
  ['not on a failed statement', sql => !REPAID.test(sql) && /unread\.status IN/.test(sql)],
  [
    'crypto only when it settles a bill, is counted or pays back an expense',
    sql =>
      /cryptoWalletId IS NULL OR \(\w+\.countsAsFlow = true AND \w+\.transferPairId IS NULL\) OR \w+\.reimbursementOfId IS NOT NULL OR \(EXISTS/.test(
        sql,
      ),
  ],
  ['paid back only while the expense counts', sql => REPAID.test(sql)],
];

function recordingQueryBuilder() {
  const wheres: string[] = [];
  const qb: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') {
          return undefined;
        }
        if (prop === 'where' || prop === 'andWhere') {
          return (sql: unknown) => {
            if (typeof sql === 'string') {
              wheres.push(sql);
            }
            return qb;
          };
        }
        if (prop === 'getMany' || prop === 'getRawMany') {
          return async () => [];
        }
        if (prop === 'getRawOne' || prop === 'getOne') {
          return async () => undefined;
        }
        return () => qb;
      },
    },
  );
  return { qb, wheres };
}

function emptyRepo() {
  return {
    find: vi.fn(async () => []),
    findOne: vi.fn(async () => null),
    count: vi.fn(async () => 0),
  };
}

function buildService() {
  const { qb, wheres } = recordingQueryBuilder();
  const transactionRepository = { ...emptyRepo(), createQueryBuilder: vi.fn(() => qb) };
  const service = buildReportsService({
    transactionRepository,
    customTableRepository: emptyRepo(),
    customTableColumnRepository: emptyRepo(),
    customTableRowRepository: emptyRepo(),
    cacheManager: { get: vi.fn(async () => undefined), set: vi.fn(async () => undefined) },
    reportHistoryRepo: emptyRepo(),
    exchangeRatesService: { getRate: vi.fn(async () => 1), getRateOrNull: vi.fn(async () => 1) },
  });
  const conditionsPerQuery = () => {
    const built = transactionRepository.createQueryBuilder.mock.calls.length;
    const counts = Object.fromEntries(
      [...COUNTABLE, ...FLOWS].map(([name, matches]) => [name, wheres.filter(matches).length]),
    );
    return { built, counts };
  };
  return { service, transactionRepository, conditionsPerQuery };
}

describe('ReportsService counts only what a report should', () => {
  const cases: Array<[string, (service: ReportsService) => Promise<unknown>]> = [
    ['daily report', service => service.generateDailyReport('ws-1', '2026-09-01')],
    ['monthly report', service => service.generateMonthlyReport('ws-1', 2026, 9)],
    ['latest transaction date', service => service.getLatestTransactionDate('ws-1')],
    [
      'custom report',
      service =>
        service.generateCustomReport('ws-1', { dateFrom: '2026-09-01', dateTo: '2026-09-30' } as any),
    ],
    ['statements summary', service => service.getStatementsSummary('ws-1', 30)],
    ['top categories', service => service.getTopCategoriesReport('ws-1', {} as any)],
    [
      'spend over time',
      service =>
        service.getSpendOverTimeReport('ws-1', {
          dateFrom: '2026-09-01',
          dateTo: '2026-09-03',
        } as any),
    ],
  ];

  it.each(cases)('%s filters every query it builds', async (_name, run) => {
    const { service, conditionsPerQuery } = buildService();

    await run(service);

    const { built, counts } = conditionsPerQuery();
    expect(built).toBeGreaterThan(0);
    expect(counts).toEqual(
      Object.fromEntries([...COUNTABLE, ...FLOWS].map(([name]) => [name, built])),
    );
  });

  it('template reports load confirmed rows only', async () => {
    const { service, transactionRepository, conditionsPerQuery } = buildService();

    await service.previewTemplate('ws-1', {
      templateId: 'pnl',
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      format: 'pdf',
    } as any);

    // The same conditions as every other figure, on the one query it builds.
    const { built, counts } = conditionsPerQuery();
    expect(built).toBe(1);
    expect(counts).toEqual(Object.fromEntries([...COUNTABLE, ...FLOWS].map(([name]) => [name, 1])));
    expect(transactionRepository.find).not.toHaveBeenCalled();
  });
});
