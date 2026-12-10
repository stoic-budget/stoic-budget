import { TaxSource, TransactionType } from '@/entities/transaction.entity';
import { DatevService } from '@/modules/datev/datev.service';
import { vatRowsOf } from '@/modules/tax/vat-parts';

vi.mock('@/modules/tax/vat-parts', () => ({ vatRowsOf: vi.fn() }));

/** The preview counts bookings, so a row booked in two parts counts twice (#1219). */
describe('DATEV preview of a row paid at two VAT rates', () => {
  it('counts one booking per rate part', async () => {
    const row = {
      id: 'paid-two-invoices',
      transactionType: TransactionType.INCOME,
      category: { type: 'income', name: 'Sales' },
      categoryId: 'sales',
      taxRate: null,
      taxSource: TaxSource.PARSED,
      taxAmount: '26.00',
      amount: '226.00',
      currency: 'EUR',
      transactionDate: '2026-03-15',
      documentNumber: 'INV-1',
      counterpartyName: 'ACME Store',
      paymentPurpose: 'Invoice',
      statement: null,
      isPrivate: false,
    };
    const query: Record<string, unknown> = {};
    for (const method of ['leftJoinAndSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
      query[method] = () => query;
    }
    query.getMany = async () => [row];
    const figures = (ratePercent: number, net: number, tax: number) => ({
      reverseCharge: false,
      sale: true,
      ratePercent,
      net,
      tax,
    });
    vi.mocked(vatRowsOf).mockResolvedValue([
      { transaction: row, figures: figures(19, 100, 19) },
      { transaction: row, figures: figures(7, 100, 7) },
    ] as never);
    const service = new DatevService(
      { find: async () => [], createQueryBuilder: () => query, manager: {} } as never,
      {} as never,
      { findOne: async () => ({ taxJurisdiction: { code: 'DE' }, vatStatus: 'registered' }) } as never,
      {
        findOne: async () => ({
          config: { chart: '03', consultantNumber: 1, clientNumber: 2, accounts: { sales: '8000' } },
        }),
      } as never,
      {} as never,
    );

    const preview = await service.preview('workspace-1', '2026-01-01', '2026-12-31', null);

    expect(preview.bookings).toBe(2);
    expect(preview.issues).toEqual([]);
  });
});
