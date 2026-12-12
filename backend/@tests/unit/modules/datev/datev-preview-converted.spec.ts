import { TransactionType } from '@/entities/transaction.entity';
import { DatevService } from '@/modules/datev/datev.service';

/** The preview says how many bookings were converted; a row it skips is no booking. */
describe('DATEV preview of foreign rows it leaves out', () => {
  it('still counts a foreign row it books', async () => {
    await expect(preview('misc', { misc: '4900' })).resolves.toMatchObject({
      bookings: 1,
      converted: 1,
    });
  });

  it.each([
    ['without a category', null],
    ['whose category has no account', 'misc'],
  ])('does not count a row %s as converted', async (_label, categoryId) => {
    await expect(preview(categoryId, {})).resolves.toMatchObject({ bookings: 0, converted: 0 });
  });

  async function preview(categoryId: string | null, accounts: Record<string, string>) {
    const row = {
      id: 'tx-1',
      transactionType: TransactionType.EXPENSE,
      category: null,
      categoryId,
      amount: '10.00',
      currency: 'USD',
      transactionDate: '2026-03-15',
      isPrivate: false,
      documentNumber: 'INV-1',
      counterpartyName: 'ACME Store',
      paymentPurpose: 'Invoice',
      statement: null,
      taxRate: null,
    };
    const query: Record<string, unknown> = {};
    for (const method of ['leftJoinAndSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
      query[method] = () => query;
    }
    query.getMany = async () => [row];
    const service = new DatevService(
      { find: async () => [], createQueryBuilder: () => query, manager: {} } as never,
      {} as never,
      { findOne: async () => ({ vatStatus: 'registered' }) } as never,
      {
        findOne: async () => ({
          config: { chart: '03', consultantNumber: 1, clientNumber: 2, accounts },
        }),
      } as never,
      { getRateOrNull: async () => 0.9 } as never,
    );

    return service.preview('workspace-1', '2026-01-01', '2026-12-31', null);
  }
});
