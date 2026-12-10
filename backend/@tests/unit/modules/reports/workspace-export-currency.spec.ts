import {
  buildWorkspaceSummaryRows,
  mapWorkspaceTransactionRows,
} from '../../../../src/modules/reports/helpers/workspace-export-rows.util';

const row = (currency: string | null) =>
  ({
    transactionDate: new Date('2026-03-05'),
    counterpartyName: 'ACME Store',
    paymentPurpose: 'Purchase',
    transactionType: 'expense',
    amount: 5,
    currency,
  }) as never;

describe('the workspace export currency column', () => {
  it('names a code that is not a currency as it is, and an empty one as the installation default', () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const rows = mapWorkspaceTransactionRows([row('usdt'), row(''), row('eur')]);

      expect(rows.map(r => r.currency)).toEqual(['USDT', 'JPY', 'EUR']);
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });
});

describe('the workspace export summary', () => {
  const rows = (...entries: Array<[string, number, number]>) =>
    mapWorkspaceTransactionRows(
      entries.map(([currency, credit, debit]) => ({ currency, credit, debit }) as never),
    );
  const labels = (summary: Array<{ Показатель: string; Значение: number }>) =>
    summary.map(line => [line.Показатель, line.Значение]).slice(3);

  it('keeps each currency its own total: this export converts nothing', () => {
    const summary = buildWorkspaceSummaryRows(rows(['USD', 100, 0], ['EUR', 100, 0.1], ['EUR', 0.2, 0]));

    expect(labels(summary)).toEqual([
      ['Сумма приходов (EUR)', 100.2],
      ['Сумма расходов (EUR)', 0.1],
      ['Баланс (EUR)', 100.1],
      ['Сумма приходов (USD)', 100],
      ['Сумма расходов (USD)', 0],
      ['Баланс (USD)', 100],
    ]);
  });

  it('with one currency names it once on each total', () => {
    expect(labels(buildWorkspaceSummaryRows(rows(['EUR', 5, 2])))).toEqual([
      ['Сумма приходов (EUR)', 5],
      ['Сумма расходов (EUR)', 2],
      ['Баланс (EUR)', 3],
    ]);
  });
});
