import { TaxSource, TransactionType } from '@/entities/transaction.entity';
import { type DatevIssue, datevTaxKey } from '@/modules/datev/datev-tax-key';
import { buildUstva } from '@/modules/tax/ustva/ustva-form';

/**
 * A row paying invoices at several rates stores their sum with no rate
 * (#1127). A DATEV booking row carries one tax key, so the export names the
 * row for the adviser to split instead of sending it without a word.
 */
const row = (over: Record<string, unknown>) =>
  ({
    id: 'paid-two-invoices',
    transactionType: TransactionType.INCOME,
    category: { type: 'income' },
    taxRate: null,
    taxSource: TaxSource.PARSED,
    taxReverseCharge: false,
    taxAmount: '26.00',
    taxNotionalAmount: '26.00',
    taxNetAmount: '200.00',
    isPrivate: false,
    ownerMemberId: null,
    ...over,
  }) as never;

describe('a row paying invoices at several rates', () => {
  it('raises an issue in the DATEV export instead of leaving the key out silently', () => {
    const issues: DatevIssue[] = [];

    expect(datevTaxKey(row({}), '03', '8400', issues)).toBeNull();
    expect(issues).toEqual([{ kind: 'mixed_rates', transactionId: 'paid-two-invoices' }]);
  });

  it('raises none for lines the invoice charged no VAT on', () => {
    const issues: DatevIssue[] = [];

    datevTaxKey(row({ taxAmount: '0.00', taxNotionalAmount: '0.00' }), '03', '8400', issues);

    expect(issues).toEqual([]);
  });

  it('lists a row whose rates cannot be told apart as an open item of the UStVA', () => {
    const form = buildUstva(2026, [
      {
        transactionId: 'paid-two-invoices',
        direction: 'income',
        reverseCharge: false,
        ratePercent: null,
        net: 200,
        tax: 26,
        payeeId: null,
        payeeName: null,
        supplyType: null,
      },
    ]);

    expect(form?.fields).toEqual([]);
    expect(form?.open).toEqual([
      expect.objectContaining({ reason: 'rate_unknown', net: 200, tax: 26, lines: [13, 14, 16] }),
    ]);
  });
});
