import { TaxSource, TransactionType } from '@/entities/transaction.entity';
import { datevBookings } from '@/modules/datev/datev-split';
import type { DatevIssue } from '@/modules/datev/datev-tax-key';
import { vatRowsOf } from '@/modules/tax/vat-parts';

vi.mock('@/modules/tax/vat-parts', () => ({ vatRowsOf: vi.fn() }));

/**
 * #1219: a row paying invoices at several VAT rates is booked once per rate
 * part, the parts adding up exactly to the row.
 */
const baseRow = {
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
}
const row = baseRow as never;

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
  extra: { vatRegistered?: boolean; contraAccount?: string; row?: never } = {},
) {
  const booked = extra.row ?? row;
  vi.mocked(vatRowsOf).mockResolvedValue(parts.map(figures => ({ transaction: booked, figures })));
  const issues: DatevIssue[] = [];
  const bookings = await datevBookings({} as never, booked, {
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

  it('takes the euro remainder on the last part, not its own proportional share', async () => {
    // 33.33 + 33.33 + 33.34 booked as 50.00 euro: each third rounds up on its own.
    const { bookings } = await book([part(19, 33.33, 0), part(7, 33.33, 0), part(19, 33.34, 0)], {
      amountMinor: 5000,
      originalMinor: 10000,
    });

    expect(bookings.map(b => b.amountMinor)).toEqual([1667, 1667, 1666]);
  });

  it('books a reverse-charge part without its notional tax', async () => {
    const { bookings } = await book(
      [{ ...part(19, 100, 19), reverseCharge: true }, part(7, 100, 7)],
      { amountMinor: 20700, originalMinor: 20700 },
    );

    expect(bookings.map(b => b.amountMinor)).toEqual([10000, 10700]);
  });

  it('absorbs a surplus of up to one cent per part into the last part', async () => {
    const { bookings } = await book(TWO_RATES, { amountMinor: 22602, originalMinor: 22602 });

    expect(bookings.map(b => [b.amountMinor, b.taxKey])).toEqual([
      [11900, '101'],
      [10702, '102'],
    ]);
  });

  it('lets a last part of nothing take the rounding cent that was left over', async () => {
    const { bookings } = await book([part(19, 100, 19), part(0, 0, 0)], {
      amountMinor: 11901,
      originalMinor: 11901,
    });

    expect(bookings.map(b => b.amountMinor)).toEqual([11900, 1]);
  });

  it('books a refund to a customer on the other side, with input-tax keys of the purchase', async () => {
    const refund = {
      ...baseRow,
      transactionType: TransactionType.EXPENSE,
      category: { type: 'expense' },
    } as never;
    const { bookings } = await book(
      [
        { ...part(19, -100, -19), sale: false },
        { ...part(7, -100, -7), sale: false },
      ],
      { amountMinor: 22600, originalMinor: 22600 },
      { row: refund },
    );

    expect(bookings.map(b => [b.side, b.amountMinor, b.taxKey])).toEqual([
      ['H', 11900, '401'],
      ['H', 10700, '402'],
    ]);
  });

  it('never books a line of nothing or less: probe of six parts, the last 0.02', async () => {
    const parts = [
      part(19, 0.01, 0),
      part(19, 80, 0),
      part(19, 90, 0),
      part(7, 70, 0),
      part(7, 30, 0),
      part(7, 0.02, 0),
    ];
    const { bookings } = await book(parts, { amountMinor: 31418, originalMinor: 283694 });

    expect(bookings.every(b => b.amountMinor > 0)).toBe(true);
    expect(bookings.reduce((total, b) => total + b.amountMinor, 0)).toBe(31418);
  });

  it('keeps every line above zero and the sum exact for any mix of parts', async () => {
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let round = 0; round < 300; round++) {
      const count = 2 + Math.floor(next() * 6);
      const parts = Array.from({ length: count }, () => {
        const net = next() < 0.2 ? 0 : Math.round(next() * 20000) / 100;
        const rate = [0, 7, 19, 2][Math.floor(next() * 4)];
        return part(rate, net, Math.round(net * rate) / 100);
      });
      const gross = parts.reduce((total, p) => total + Math.round((p.net + p.tax) * 100), 0);
      const originalMinor = Math.max(gross + Math.floor(next() * 3000) - 1, 1);
      const amountMinor = Math.max(Math.round(originalMinor * (0.1 + next() * 2)), 1);

      const { bookings } = await book(parts, { amountMinor, originalMinor });

      expect(bookings.reduce((total, b) => total + b.amountMinor, 0)).toBe(amountMinor);
      expect(bookings.every(b => b.amountMinor > 0)).toBe(true);
    }
  });
});
