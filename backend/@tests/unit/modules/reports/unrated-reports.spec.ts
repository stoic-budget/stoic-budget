import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ExportFormat } from '@/modules/reports/dto/export-report.dto';
import { TransactionType } from '@/entities/transaction.entity';
import { buildReportsService } from './helpers/build-reports-service';

// A workspace in EUR with a currency nobody has a rate for (ZZQ): no part is shown as the whole.

const row = (id: string, name: string, amount: number, currency = 'EUR') => ({
  id,
  amount: String(amount),
  debit: String(amount),
  currency,
  transactionType: TransactionType.EXPENSE,
  counterpartyName: name,
  transactionDate: new Date('2026-03-02T00:00:00Z'),
  updatedAt: new Date('2026-03-02T00:00:00Z'),
  category: { id: `cat-${name}`, name },
  categoryId: `cat-${name}`,
  statement: { bankName: `${name} Bank` },
});

const rows = () => [
  row('1', 'Dear', 900),
  row('2', 'Often', 40, 'ZZQ'),
  row('3', 'Often', 50, 'ZZQ'),
  row('4', 'Cheap', 5),
];

function service(transactions: unknown[]) {
  const qb: Record<string, unknown> = {};
  for (const name of ['leftJoinAndSelect', 'where', 'andWhere', 'orderBy', 'take']) {
    qb[name] = () => qb;
  }
  qb.getMany = async () => transactions;
  return buildReportsService({
    transactionRepository: { createQueryBuilder: () => qb },
    exchangeRatesService: { getRate: async () => 1, getRateOrNull: async () => null },
  });
}

const period = { dateFrom: '2026-03-01', dateTo: '2026-03-31' };

describe('top categories report without a rate', () => {
  it('cuts nothing off a ranking that has a figure nobody can tell', async () => {
    const result = await service(rows()).getTopCategoriesReport('ws-1', {
      ...period,
      limit: 1,
    } as never);

    expect(result.categories.map(item => [item.name, item.amount])).toEqual([
      ['Often', null],
      ['Dear', 900],
      ['Cheap', 5],
    ]);
    expect(result.counterparties.map(item => item.name)).toEqual(['Often', 'Dear', 'Cheap']);
    expect(result.banks.map(item => item.bankName)).toEqual([
      'Often Bank',
      'Dear Bank',
      'Cheap Bank',
    ]);
  });
});

describe('statements summary without a rate', () => {
  it('keeps the series and rankings, with a dash on each figure holding an unrated row', async () => {
    const result = await service(rows()).getStatementsSummary('ws-1', 3650);

    expect(result.missingRates).toEqual(['ZZQ']);
    expect(result.timeseries.some(day => day.expense === null)).toBe(true);
    expect(result.categories.map(share => share.amount)).toContain(null);
    expect(result.recent.map(item => item.amount)).toEqual([-900, null, null, -5]);
  });
});

describe('custom report without a rate', () => {
  const custom = () =>
    service(rows()).generateCustomReport('ws-1', { ...period, groupBy: 'category' } as never);

  it('has no total for the group or amount for the row, and ranks no group by money', async () => {
    const result = await custom();

    expect(result.groups.map(group => [group.label, group.totalAmount])).toEqual([
      ['Often', null],
      ['Dear', 900],
      ['Cheap', 5],
    ]);
    expect(result.groups[0].transactions.map(item => item.amount)).toEqual([null, null]);
  });

  it.each([ExportFormat.CSV])('exports a dash and names the currency (%s)', async format => {
    const reports = service(rows());
    const report = await reports.generateCustomReport('ws-1', {
      ...period,
      groupBy: 'category',
    } as never);
    const file = path.join(os.tmpdir(), `unrated-${process.pid}.${format}`);
    const { exportToCSV } = await import('@/modules/reports/helpers/report-export-writers.util');

    await exportToCSV(report, file, 'en');
    const text = fs.readFileSync(file, 'utf-8');
    fs.unlinkSync(file);

    expect(text).toContain('No exchange rate for ZZQ');
    expect(text).toContain('Often,02.03.2026'.slice(0, 5));
    expect(text).toMatch(/Often,2026-03-02,Often,—,Often/);
  });
});

describe('daily export without a rate', () => {
  it('names the currency beside its dashes', async () => {
    const { exportToCSV, exportToExcel } = await import(
      '@/modules/reports/helpers/report-export-writers.util'
    );
    const xlsx = await import('xlsx');
    const daily = {
      date: '2026-03-02',
      currency: 'EUR',
      missingRates: ['ZZQ'],
      income: { totalAmount: null, transactionCount: 0 },
      expense: { totalAmount: null, transactionCount: 2 },
      summary: { difference: null },
    } as never;
    const base = path.join(os.tmpdir(), `unrated-daily-${process.pid}`);

    await exportToCSV(daily, `${base}.csv`, 'en');
    await exportToExcel(daily, `${base}.xlsx`, 'en');
    const csv = fs.readFileSync(`${base}.csv`, 'utf-8');
    const book = xlsx.read(fs.readFileSync(`${base}.xlsx`), { type: 'buffer' });
    const sheet = xlsx.utils.sheet_to_csv(book.Sheets[book.SheetNames[0]]);
    fs.unlinkSync(`${base}.csv`);
    fs.unlinkSync(`${base}.xlsx`);

    expect(csv).toContain('No exchange rate for ZZQ');
    expect(sheet).toContain('No exchange rate for ZZQ');
    // The CSV opens with the UTF-8 BOM, so Excel reads translated headers right.
    expect(csv.startsWith('\uFEFF')).toBe(true);
  });
});
