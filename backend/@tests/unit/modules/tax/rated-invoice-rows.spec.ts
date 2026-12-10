import { applyArrivedRates } from '@/modules/tax/rated-invoice-rows';
import { TaxSource, type Transaction } from '@/entities/transaction.entity';

vi.mock('@/modules/payables/invoice-payment-tax', () => ({
  invoiceFiguresOf: async () => ({ taxAmount: 7.7, taxNetAmount: 110, taxRateId: null }),
}));

describe('applyArrivedRates', () => {
  const transactions = { manager: { exists: async () => false } } as never;
  const waiting = (taxLocked: boolean) =>
    ({ taxSource: TaxSource.PARSED, taxAmount: null, taxLocked }) as unknown as Transaction;

  it('rates a waiting row, and never one that is locked', async () => {
    const open = waiting(false);
    const locked = waiting(true);

    await expect(applyArrivedRates(transactions, 'workspace-1', [open, locked])).resolves.toEqual([
      open,
    ]);
    expect(open.taxAmount).toBe(7.7);
    expect(locked.taxAmount).toBeNull();
  });
});
