import { TransactionType } from '@/entities/transaction.entity';
import { buildReportsService } from './helpers/build-reports-service';

// A report document never prints a partial total: with one amount lacking a rate, every figure
// that adds rows up is a dash and the currency is named.

const WS_ID = 'ws-unrated';
const PERIOD = { dateFrom: '2025-01-01', dateTo: '2025-01-31', format: 'pdf' };

function row(id: string, currency: string, transactionType: TransactionType, category: string) {
  return {
    id,
    amount: 100,
    currency,
    transactionType,
    transactionDate: '2025-01-10',
    counterpartyName: 'ACME Store',
    comments: null,
    categoryId: category,
    category: { name: category },
    wallet: null,
    tags: [],
    isPrivate: false,
    ownerMemberId: null,
  };
}

const rows = [
  row('tx-1', 'KZT', TransactionType.EXPENSE, 'Fuel'),
  row('tx-2', 'USD', TransactionType.EXPENSE, 'Rent'),
  row('tx-3', 'KZT', TransactionType.INCOME, 'Sales'),
];

function preview(templateId: string, source = rows, rate = (from: string) => (from === 'USD' ? null : 1)) {
  const qb: any = {
    where: vi.fn(() => qb),
    andWhere: vi.fn(() => qb),
    leftJoinAndSelect: vi.fn(() => qb),
    getMany: vi.fn(async () => source.map(item => ({ ...item }))),
  };
  const service = buildReportsService({
    transactionRepository: { createQueryBuilder: vi.fn(() => qb) },
    exchangeRatesService: {
      getRateOrNull: vi.fn(async (from: string) => rate(from)),
    },
  });
  return service.previewTemplate(WS_ID, { templateId, ...PERIOD } as any);
}

/** Every number a document prints in totals and footer. */
const totalsOf = (document: Awaited<ReturnType<typeof preview>>) => [
  ...document.sections.flatMap(section => section.total ?? []),
  ...(document.footer ?? []).flat(),
];

describe('Report templates — a currency without a rate', () => {
  it.each(['pnl', 'cash-flow', 'category-by-month'])('%s adds nothing up', async templateId => {
    const document = await preview(templateId);

    expect(document.notes?.[0]).toContain('USD');
    expect(totalsOf(document).filter(cell => typeof cell === 'number')).toEqual([]);
    expect(totalsOf(document)).toContain('—');
    expect(
      document.sections.flatMap(section => section.rows.flat()).filter(c => typeof c === 'number'),
    ).toEqual([]);
  });

  it('expense by category keeps the counts and dashes money and shares', async () => {
    const document = await preview('expense-by-category');

    expect(document.sections[0].total).toEqual(['TOTAL', '', '—', 2, '—']);
    for (const line of document.sections[0].rows) expect(line.slice(2)).toEqual(['—', 1, '—']);
  });

  it('monthly summary ranks nothing and states no totals', async () => {
    const document = await preview('monthly-summary');

    expect(document.sections[0].rows.map(line => line[1])).toEqual(['—', '—', 3, '—']);
    expect(document.sections[1].rows).toEqual([]);
    expect(document.footer?.[0]?.[1]).toBe('—');
  });

  it('the register dashes the unrated row and the total, and keeps the original amount', async () => {
    const document = await preview('transaction-register');
    const byId = new Map(document.sections[0].rows.map(line => [line[10], line]));

    expect(byId.get('tx-2')?.[5]).toBe('—');
    expect(byId.get('tx-2')?.[6]).toBe('100 USD');
    expect(byId.get('tx-1')?.[5]).toBe(-100);
    expect(document.sections[0].total?.[5]).toBe('—');
  });

  it('counts a row with no currency code in the workspace currency, with no rate named', async () => {
    const document = await preview(
      'pnl',
      [row('tx-4', '', TransactionType.EXPENSE, 'Fuel')],
      () => null,
    );

    expect(document.notes ?? []).toEqual([]);
    expect(totalsOf(document)).not.toContain('—');
  });
});
