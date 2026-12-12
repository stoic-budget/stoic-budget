import { TaxFilingPeriod } from '../../../../src/entities/tax-jurisdiction.entity';
import { VatStatus } from '../../../../src/entities/workspace.entity';
import { accountFlowTotals } from '../../../../src/modules/investments/account-flow-totals';
import { figuresOf } from '../../../../src/modules/tax/return-figures';
import { buildTaxReturnCsv } from '../../../../src/modules/tax/tax-return-document';
import { UstvaService } from '../../../../src/modules/tax/ustva/ustva.service';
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

  it('leaves the VAT advance return boxes empty while a row has no rate', async () => {
    const service = new UstvaService(
      {
        findOne: async () => ({
          taxJurisdiction: { code: 'DE' },
          vatStatus: VatStatus.REGISTERED,
          currency: 'EUR',
        }),
      } as never,
      {} as never,
      {} as never,
      {
        getVatFiling: async () => ({ extension: false, frequency: TaxFilingPeriod.QUARTERLY }),
      } as never,
    );
    vi.spyOn(service as any, 'rowsOf').mockResolvedValue({
      rows: [
        {
          transactionId: 'tx-2',
          direction: 'income',
          reverseCharge: false,
          ratePercent: 19,
          net: 100,
          tax: 19,
          payeeId: null,
          payeeName: null,
          supplyType: null,
        },
      ],
      missingRates: MISSING,
    });

    const result = await service.build('ws-1', '2026-01-01', '2026-03-31');

    expect(result.form?.fields.length).toBeGreaterThan(0);
    expect(result.form?.fields.every(field => field.amount === null)).toBe(true);
  });

  it('leaves the advance payment and the unplaced amounts empty too', async () => {
    const service = new UstvaService(
      {
        findOne: async () => ({
          taxJurisdiction: { code: 'DE' },
          vatStatus: VatStatus.REGISTERED,
          currency: 'EUR',
        }),
      } as never,
      {} as never,
      {} as never,
      {
        getVatFiling: async () => ({ extension: false, frequency: TaxFilingPeriod.QUARTERLY }),
      } as never,
    );
    const row = {
      direction: 'income',
      reverseCharge: false,
      payeeId: null,
      payeeName: null,
      supplyType: null,
      net: 100,
    };
    vi.spyOn(service as any, 'rowsOf').mockResolvedValue({
      rows: [
        { ...row, transactionId: 'tx-3', ratePercent: 19, tax: 19 },
        // A sale at 0% cannot be placed on a line: it is listed as open.
        { ...row, transactionId: 'tx-4', ratePercent: 0, tax: 0 },
      ],
      missingRates: MISSING,
    });

    const result = await service.build('ws-1', '2026-01-01', '2026-03-31');

    expect(result.form?.kz83).toBeNull();
    expect(result.form?.open.map(item => [item.net, item.tax])).toEqual([[null, null]]);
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
