import { accountFlowTotals } from '../../../../src/modules/investments/account-flow-totals';
import { figuresOf } from '../../../../src/modules/tax/return-figures';
import { buildTaxReturnCsv } from '../../../../src/modules/tax/tax-return-document';
import { uncountedUpTo } from '../../../../src/modules/wallets/balance-check-queries';

const MISSING = [{ transactionId: 'tx-1', date: '2026-01-10', currency: 'XTS' }];

describe('no exchange rate, no total', () => {
  const totals = { outputTax: 19, inputTax: 7, netPayable: 12, missingRates: MISSING };

  it('answers a return with a row left out as unknown, and prints dashes for it', () => {
    const figures = figuresOf(totals as never);
    expect(figures).toEqual({ outputTax: null, inputTax: null, netPayable: null });

    const csv = buildTaxReturnCsv({
      jurisdictionName: 'Testland',
      taxName: 'VAT',
      periodStart: '2026-01-01',
      periodEnd: '2026-03-31',
      status: 'draft',
      filedAt: null,
      currency: 'EUR',
      lines: [],
      ...figures,
    }).toString('utf8');
    expect(csv).toMatch(/Output tax[",]+—/);
    expect(csv).not.toContain('0.00');
  });

  it('gives no net effect of rows in Review when one has no rate to the account', async () => {
    const query: Record<string, unknown> = {};
    for (const name of ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'addGroupBy']) {
      query[name] = () => query;
    }
    query.getRawMany = async () => [
      { currency: 'EUR', date: '2026-01-10', net: '40', count: '1' },
      { currency: 'XTS', date: '2026-01-10', net: '500', count: '1' },
    ];

    const pending = await uncountedUpTo(
      { createQueryBuilder: () => query } as never,
      { getRateOrNull: async () => null } as never,
      { workspaceId: 'ws-1', wallet: { id: 'w-1', currency: 'EUR' }, date: '2026-01-31' },
      'in_review',
    );

    expect(pending).toEqual({ count: 2, amount: null });
  });

  it('gives no contributed or income figure for an account with a flow that has no rate', () => {
    const flow = { accountId: 'a-1', kind: 'contribution' as const, value: 100 };
    const totalsOf = accountFlowTotals(
      [flow, { ...flow, value: 0, unrated: true, currency: 'XTS', date: '2026-02-10' }] as never,
      'a-1',
    );

    expect(totalsOf).toEqual({
      contributed: null,
      withdrawn: null,
      income: null,
      netInvested: null,
      missing: [{ currency: 'XTS', firstDay: '2026-02-10' }],
    });
  });
});
