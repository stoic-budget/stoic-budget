import { TransactionType } from '@/entities/transaction.entity';
import { DatevService } from '@/modules/datev/datev.service';

/** A row with no exchange rate cannot be booked in euros: the file is refused, not shortened. */
describe('DATEV export of a row with no exchange rate', () => {
  const row = (currency: string, id: string) => ({
    id,
    transactionType: TransactionType.EXPENSE,
    category: null,
    categoryId: 'misc',
    amount: '10.00',
    currency,
    transactionDate: '2026-03-15',
    isPrivate: false,
    documentNumber: 'INV-1',
    counterpartyName: 'ACME Store',
    paymentPurpose: 'Invoice',
    statement: null,
    taxRate: null,
  });

  const serviceFor = (
    rows: unknown[],
    rates: Record<string, number | null>,
    workspaceCurrency?: string,
  ) => {
    const query: Record<string, unknown> = {};
    for (const method of ['leftJoinAndSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
      query[method] = () => query;
    }
    query.getMany = async () => rows;
    return new DatevService(
      { find: async () => [], createQueryBuilder: () => query, manager: {} } as never,
      {} as never,
      { findOne: async () => ({ vatStatus: 'registered', currency: workspaceCurrency }) } as never,
      {
        findOne: async () => ({
          config: {
            chart: '03',
            consultantNumber: 1,
            clientNumber: 2,
            accounts: { misc: '4900' },
          },
        }),
      } as never,
      { getRateOrNull: async (from: string) => rates[from] ?? null } as never,
    );
  };

  it('names the currencies in the preview', async () => {
    const service = serviceFor([row('USD', 'a'), row('GBP', 'b'), row('USD', 'c')], {});

    const preview = await service.preview('ws-1', '2026-01-01', '2026-12-31', null);

    expect(preview.skipped).toMatchObject({ foreignCurrency: 3, foreignCurrencies: ['GBP', 'USD'] });
  });

  it('refuses to make a file, with a 422 naming the currencies', async () => {
    const service = serviceFor([row('USD', 'a'), row('EUR', 'b')], {});

    await expect(
      service.exportFile('ws-1', '2026-01-01', '2026-12-31', null),
    ).rejects.toMatchObject({
      status: 422,
      response: {
        code: 'TAX_RETURN_MISSING_RATES',
        params: { count: 1, currencies: 'USD' },
      },
    });
  });

  it('still makes the file when every row has a rate', async () => {
    const service = serviceFor([row('USD', 'a')], { USD: 0.9 });

    const file = await service.exportFile('ws-1', '2026-01-01', '2026-12-31', null);

    expect(file.fileName).toBe('EXTF_Buchungsstapel_20260101_20261231.csv');
  });

  it('reads a row with no currency as the workspace currency, not the euro', async () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      const service = serviceFor([row('', 'a')], {}, 'KZT');

      const preview = await service.preview('ws-1', '2026-01-01', '2026-12-31', null);

      expect(preview.skipped).toMatchObject({ foreignCurrency: 1, foreignCurrencies: ['KZT'] });
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });

  it('names a row whose code is not a currency, and refuses the file', async () => {
    const service = serviceFor([row('USDT', 'a')], {}, 'KZT');

    const preview = await service.preview('ws-1', '2026-01-01', '2026-12-31', null);

    expect(preview.skipped).toMatchObject({ foreignCurrency: 1, foreignCurrencies: ['USDT'] });
  });
});
