import { IsNull, Not, Or } from 'typeorm';
import { TaxSource } from '../../../../src/entities/transaction.entity';
import { backfillInvoiceVat } from '../../../../src/modules/payables/invoice-vat-backfill';
import { invoiceFiguresOf } from '../../../../src/modules/payables/invoice-payment-tax';

vi.mock('../../../../src/modules/payables/invoice-payment-tax', () => ({
  invoiceFiguresOf: vi.fn(),
}));

describe('invoice VAT backfill: the guarded UPDATE', () => {
  it('only touches a row that is not tax-locked and not picked by hand', async () => {
    const update = vi.fn(async () => ({ affected: 1 }));
    const row = {
      id: 'row-1',
      taxLocked: false,
      taxSource: TaxSource.DEFAULT,
      taxRateId: 'rate-a',
      taxAmount: 36.08,
      taxNetAmount: 189.92,
      taxNotionalAmount: 36.08,
      taxReverseCharge: false,
    };
    vi.mocked(invoiceFiguresOf).mockResolvedValue({
      taxRateId: null,
      taxRuleId: null,
      taxSource: TaxSource.PARSED,
      taxAmount: 26,
      taxNetAmount: 200,
      taxNotionalAmount: 26,
      taxReverseCharge: false,
    });
    const manager = {
      query: vi.fn(async () => []),
      getRepository: () => ({ findOne: async () => row, update }),
    };
    const dataSource = {
      query: vi
        .fn()
        .mockResolvedValueOnce([{ id: 'ws-1' }])
        .mockResolvedValueOnce([{ id: 'row-1' }])
        .mockResolvedValueOnce([]),
      transaction: async (work: (m: unknown) => unknown) => work(manager),
    };

    await backfillInvoiceVat(dataSource as never, { dryRun: false });

    expect(update).toHaveBeenCalledWith(
      {
        id: 'row-1',
        workspaceId: 'ws-1',
        taxLocked: false,
        taxSource: Or(IsNull(), Not(TaxSource.MANUAL)),
      },
      expect.objectContaining({ taxSource: TaxSource.PARSED, taxAmount: 26 }),
    );
  });
});
