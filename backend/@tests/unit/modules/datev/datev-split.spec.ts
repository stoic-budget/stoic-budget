import { TaxSource, TransactionType } from '@/entities/transaction.entity';
import { datevBookings } from '@/modules/datev/datev-split';
import type { DatevIssue } from '@/modules/datev/datev-tax-key';
import { vatRowsOf } from '@/modules/tax/vat-parts';

vi.mock('@/modules/tax/vat-parts', () => ({ vatRowsOf: vi.fn() }));

/**
 * #1219: a row paying invoices at several VAT rates is booked once per rate
 * part, the parts adding up exactly to the row.
 */
const row = {
  id: 'paid-two-invoices',
  transactionType: TransactionType.INCOME,
  category: { type: 'income' },
  taxRate: null,
  taxSource: TaxSource.PARSED,
  taxReverseCharge: false,
  taxAmount: '26.00',
  documentNumber: 'INV-2026-001',
  counterpartyName: 'ACME Store',
  paymentPurpose: 'Invoice',
  statement: null,
  isPrivate: false,
  ownerMemberId: null,
} as never;

const settings = { chart: '03' as const, bankAccount: '1200', bankAccounts: {} };
const part = (ratePercent: number | null, net: number, tax: number) => ({
  reverseCharge: false,
  sale: true,
  ratePercent,
  net,
  tax,
});
const TWO_RATES = [part(19, 100, 19), part(7, 100, 7)];

async function book(
  parts: ReturnType<typeof part>[],
  amounts: { amountMinor: number; originalMinor: number },
  extra: { vatRegistered?: boolean; contraAccount?: string } = {},
) {
  vi.mocked(vatRowsOf).mockResolvedValue(parts.map(figures => ({ transaction: row, figures })));
  const issues: DatevIssue[] = [];
  const bookings = await datevBookings({} as never, row, {
    amounts: { ...amounts, suffix: '' },
    settings,
    vatRegistered: extra.vatRegistered ?? true,
    issues,
    contraAccount: extra.contraAccount ?? '8000',
    date: '2026-03-15',
  });
  return { bookings, issues };
}

describe('DATEV booking of a row paying several VAT rates', () => {
  it('books one line per rate with its own key, same date and document', async () => {
    const { bookings, issues } = await book(TWO_RATES, { amountMinor: 22600, originalMinor: 22600 });

    expect(bookings.map(b => [b.amountMinor, b.taxKey])).toEqual([
      [11900, '101'],
      [10700, '102'],
    ]);
    expect(new Set(bookings.map(b => `${b.date}|${b.documentNumber}|${b.side}`)).size).toBe(1);
    expect(issues).toEqual([]);
  });

  it('adds up to the row in euros, the last part taking the rounding remainder', async () => {
    // A USD row of 226.00 booked at 0.91234 EUR: 206.19 in total.
    const { bookings } = await book(TWO_RATES, { amountMinor: 20619, originalMinor: 22600 });

    expect(bookings.map(b => b.amountMinor)).toEqual([10857, 9762]);
    expect(bookings.reduce((total, b) => total + b.amountMinor, 0)).toBe(20619);
  });

  it('books money beyond the invoice payments on its own line with no key', async () => {
    const { bookings } = await book(TWO_RATES, { amountMinor: 25000, originalMinor: 25000 });

    expect(bookings.map(b => [b.amountMinor, b.taxKey])).toEqual([
      [11900, '101'],
      [10700, '102'],
      [2400, null],
    ]);
  });

  it('gives lines the invoice charged no VAT on no key and no issue', async () => {
    const { bookings, issues } = await book([part(19, 100, 19), part(null, 50, 0)], {
      amountMinor: 16900,
      originalMinor: 16900,
    });

    expect(bookings.map(b => [b.amountMinor, b.taxKey])).toEqual([
      [11900, '101'],
      [5000, null],
    ]);
    expect(issues).toEqual([]);
  });

  it('flags the part whose rate is not the one an automatic account books', async () => {
    const { bookings, issues } = await book(
      TWO_RATES,
      { amountMinor: 22600, originalMinor: 22600 },
      { contraAccount: '8400' },
    );

    expect(bookings.map(b => [b.amountMinor, b.taxKey])).toEqual([
      [11900, null],
      [10700, null],
    ]);
    expect(issues).toEqual([
      expect.objectContaining({ kind: 'automatic_rate_mismatch', accountRate: 19, rate: 7 }),
    ]);
  });

  it('keeps one flagged booking for a row that cannot be split', async () => {
    const { bookings, issues } = await book([part(null, 200, 26)], {
      amountMinor: 22600,
      originalMinor: 22600,
    });

    expect(bookings.map(b => [b.amountMinor, b.taxKey])).toEqual([[22600, null]]);
    expect(issues).toEqual([{ kind: 'mixed_rates', transactionId: 'paid-two-invoices' }]);
  });

  it('keeps one flagged booking when the parts exceed the row', async () => {
    const { bookings, issues } = await book(TWO_RATES, { amountMinor: 20000, originalMinor: 20000 });

    expect(bookings).toHaveLength(1);
    expect(issues).toEqual([{ kind: 'mixed_rates', transactionId: 'paid-two-invoices' }]);
  });

  it('books a business that is not VAT-registered once, with no keys', async () => {
    const { bookings } = await book(TWO_RATES, { amountMinor: 22600, originalMinor: 22600 }, { vatRegistered: false });

    expect(bookings.map(b => [b.amountMinor, b.taxKey])).toEqual([[22600, null]]);
  });
});
