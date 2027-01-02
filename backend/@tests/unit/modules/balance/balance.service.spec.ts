import { In, Not } from 'typeorm';
import * as XLSX from 'xlsx';
import { BalanceAccountSubType, BalanceAccountType, type BalanceSnapshot } from '@/entities';
import { BalanceService } from '@/modules/balance/balance.service';
import { NET_WORTH_SCOPE } from '@/modules/balance/balance-cash-series';
import { DEFAULT_BALANCE_ACCOUNTS } from '@/modules/balance/balance-default-accounts';
import { BalanceHistoryService } from '@/modules/balance/balance-history.service';
import { PERSONAL_BALANCE_ACCOUNTS } from '@/modules/balance/balance-personal-accounts';
import { BalancePersonalLayoutService } from '@/modules/balance/balance-personal-layout.service';
import { BadRequestException } from '@nestjs/common';

/** A chainable query builder that answers `getRawMany` with `rows`. */
function queryBuilderReturning(rows: unknown[]) {
  const builder: any = {};
  for (const method of [
    'leftJoin',
    'select',
    'addSelect',
    'where',
    'andWhere',
    'groupBy',
    'addGroupBy',
    'orderBy',
    'addOrderBy',
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  builder.getRawMany = vi.fn(async () => rows);
  return builder;
}

function createRepoMock() {
  // seedDefaultAccounts() сидит в транзакции; менеджер прокидывает вызовы
  // в тот же мок-репозиторий, чтобы ассерты не менялись.
  const repo: any = {
    count: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn((input: unknown) => input),
    save: vi.fn(async (input: unknown) => input),
    remove: vi.fn(async (input: unknown) => input),
    update: vi.fn(async () => ({ affected: 1 })),
    delete: vi.fn(async () => ({ affected: 1 })),
    createQueryBuilder: vi.fn(),
  };
  const manager = {
    query: vi.fn(),
    getRepository: vi.fn(() => repo),
    transaction: vi.fn(async (cb: (m: unknown) => Promise<unknown>) => cb(manager)),
  };
  repo.manager = manager;
  return repo;
}

describe('BalanceService', () => {
  let service: BalanceService;
  let layout: BalancePersonalLayoutService;
  let history: BalanceHistoryService;
  const balanceAccountRepository = createRepoMock();
  const balanceSnapshotRepository = createRepoMock();
  const walletRepository = createRepoMock();
  const transactionRepository = createRepoMock();
  const statementRepository = createRepoMock();
  const workspaceRepository = createRepoMock();
  const auditService = { createEvent: vi.fn() } as any;
  const exchangeRatesService = { getRateOrNull: vi.fn() } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    // getWorkspaceCurrency() reads the workspace on every balance sheet build.
    workspaceRepository.findOne.mockResolvedValue({ currency: 'KZT' });
    // No credit card or loan unless a test says so.
    walletRepository.find.mockResolvedValue([]);
    // No bank statements unless a test says so.
    statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));
    // No rows booked to no account unless a test says so.
    (transactionRepository as any).query = vi.fn().mockResolvedValue([]);

    service = new BalanceService(
      balanceAccountRepository,
      balanceSnapshotRepository,
      walletRepository,
      transactionRepository,
      statementRepository,
      workspaceRepository,
      auditService,
      exchangeRatesService,
    );
    layout = new BalancePersonalLayoutService(
      balanceAccountRepository,
      workspaceRepository,
      service,
      auditService,
    );
    history = new BalanceHistoryService(
      balanceAccountRepository,
      balanceSnapshotRepository,
      workspaceRepository,
      auditService,
    );
  });

  it('seeds default accounts when workspace has none', async () => {
    balanceAccountRepository.count.mockResolvedValue(0);
    balanceAccountRepository.save.mockImplementation(async (input: any) => ({
      ...input,
      id: `acc-${input.code}`,
    }));

    await service.seedDefaultAccounts('ws-1');

    expect(balanceAccountRepository.save).toHaveBeenCalledTimes(DEFAULT_BALANCE_ACCOUNTS.length);
    const savedCodes = balanceAccountRepository.save.mock.calls.map((call: any[]) => call[0].code);
    expect(savedCodes).toEqual(DEFAULT_BALANCE_ACCOUNTS.map(account => account.code));
  });

  it('seeds the household chart for a home workspace', async () => {
    balanceAccountRepository.count.mockResolvedValue(0);
    workspaceRepository.findOne.mockResolvedValue({
      currency: 'KZT',
      settings: { profile: 'home' },
    });
    balanceAccountRepository.save.mockImplementation(async (input: any) => ({
      ...input,
      id: `acc-${input.code}`,
    }));

    await service.seedDefaultAccounts('ws-1');

    const savedCodes = balanceAccountRepository.save.mock.calls.map((call: any[]) => call[0].code);
    expect(savedCodes).toEqual(PERSONAL_BALANCE_ACCOUNTS.map(account => account.code));
    // No Roman numerals and no "non-current assets" in a household's own sheet.
    expect(savedCodes).not.toContain('ASSET_NON_CURRENT');
  });

  it('keeps the two codes the rest of the app looks accounts up by', () => {
    const codes = PERSONAL_BALANCE_ACCOUNTS.map(account => account.code);

    // Cash is computed from the wallets by code; investment accounts are
    // created under the investments section by code.
    expect(codes).toContain('ASSET_CASH');
    expect(codes).toContain('ASSET_INVESTMENTS');
  });

  it('treats a concurrent-seed unique violation as success, not an error', async () => {
    balanceAccountRepository.count.mockResolvedValue(0);
    balanceAccountRepository.save.mockRejectedValue({ driverError: { code: '23505' } });

    await expect(service.seedDefaultAccounts('ws-1')).resolves.toBeUndefined();
  });

  it('calculates totals from manual and auto-computed lines', async () => {
    balanceAccountRepository.count.mockResolvedValue(3);
    balanceAccountRepository.find.mockResolvedValue([
      {
        id: 'asset-root',
        code: 'ASSET_NON_CURRENT',
        name: 'Assets section',
        accountType: BalanceAccountType.ASSET,
        subType: BalanceAccountSubType.NON_CURRENT_ASSET,
        isEditable: false,
        isAutoComputed: false,
        isExpandable: false,
        position: 0,
        parentId: null,
        createdAt: new Date(),
      },
      {
        id: 'asset-fixed',
        code: 'ASSET_FIXED',
        name: 'Fixed',
        accountType: BalanceAccountType.ASSET,
        subType: BalanceAccountSubType.NON_CURRENT_ASSET,
        isEditable: true,
        isAutoComputed: false,
        isExpandable: false,
        position: 0,
        parentId: 'asset-root',
        createdAt: new Date(),
      },
      {
        id: 'asset-cash',
        code: 'ASSET_CASH',
        name: 'Cash',
        accountType: BalanceAccountType.ASSET,
        subType: BalanceAccountSubType.CASH,
        isEditable: false,
        isAutoComputed: true,
        isExpandable: false,
        position: 1,
        parentId: null,
        createdAt: new Date(),
      },
      {
        id: 'equity-root',
        code: 'EQUITY_SECTION',
        name: 'Equity',
        accountType: BalanceAccountType.EQUITY,
        subType: BalanceAccountSubType.EQUITY,
        isEditable: false,
        isAutoComputed: false,
        isExpandable: false,
        position: 0,
        parentId: null,
        createdAt: new Date(),
      },
      {
        id: 'equity-retained',
        code: 'EQUITY_RETAINED_EARNINGS',
        name: 'Retained earnings',
        accountType: BalanceAccountType.EQUITY,
        subType: BalanceAccountSubType.EQUITY,
        isEditable: false,
        isAutoComputed: true,
        isExpandable: false,
        position: 0,
        parentId: 'equity-root',
        createdAt: new Date(),
      },
    ]);

    vi
      .spyOn(service as any, 'getLatestSnapshotMap')
      .mockResolvedValue(new Map([['asset-fixed', { amount: 100 } as BalanceSnapshot]]));
    vi
      .spyOn(service as any, 'getAutoComputedCashBalance')
      .mockResolvedValue(new Map([['KZT', 300]]));
    vi.spyOn(service as any, 'getRetainedEarnings').mockResolvedValue(new Map([['KZT', 400]]));

    const result = await service.getBalanceSheet('ws-1', '2026-02-15');

    expect(result.assets.total).toBe(400);
    expect(result.liabilities.total).toBe(400);
    expect(result.isBalanced).toBe(true);
    expect(result.difference).toBe(0);
  });

  it('returns localized account names for requested locale', async () => {
    balanceAccountRepository.count.mockResolvedValue(1);
    balanceAccountRepository.find.mockResolvedValue([
      {
        id: 'asset-cash',
        code: 'ASSET_CASH',
        name: 'III. Деньги',
        nameEn: 'III. Cash',
        nameKk: 'III. Ақша',
        accountType: BalanceAccountType.ASSET,
        subType: BalanceAccountSubType.CASH,
        isEditable: false,
        isAutoComputed: true,
        isExpandable: false,
        position: 0,
        parentId: null,
        createdAt: new Date(),
      },
    ]);

    vi.spyOn(service as any, 'getLatestSnapshotMap').mockResolvedValue(new Map());
    vi
      .spyOn(service as any, 'getAutoComputedCashBalance')
      .mockResolvedValue(new Map([['KZT', 1000]]));
    vi.spyOn(service as any, 'getRetainedEarnings').mockResolvedValue(new Map());

    const resultEn = await service.getBalanceSheet('ws-1', '2026-04-02', 'en');
    expect(resultEn.assets.sections[0].name).toBe('III. Cash');

    const resultKk = await service.getBalanceSheet('ws-1', '2026-04-02', 'kk');
    expect(resultKk.assets.sections[0].name).toBe('III. Ақша');

    const resultRu = await service.getBalanceSheet('ws-1', '2026-04-02', 'ru');
    expect(resultRu.assets.sections[0].name).toBe('III. Деньги');
  });

  it('uses localized labels in excel export', async () => {
    balanceAccountRepository.count.mockResolvedValue(1);
    balanceAccountRepository.find.mockResolvedValue([
      {
        id: 'asset-cash',
        code: 'ASSET_CASH',
        name: 'III. Деньги',
        nameEn: 'III. Cash',
        nameKk: 'III. Ақша',
        accountType: BalanceAccountType.ASSET,
        subType: BalanceAccountSubType.CASH,
        isEditable: false,
        isAutoComputed: true,
        isExpandable: false,
        position: 0,
        parentId: null,
        createdAt: new Date(),
      },
    ]);

    vi.spyOn(service as any, 'getLatestSnapshotMap').mockResolvedValue(new Map());
    vi
      .spyOn(service as any, 'getAutoComputedCashBalance')
      .mockResolvedValue(new Map([['KZT', 1000]]));
    vi.spyOn(service as any, 'getRetainedEarnings').mockResolvedValue(new Map());

    const payload = await service.exportBalanceSheet(
      'ws-1',
      { format: 'excel', date: '2026-04-02', locale: 'en' } as any,
      'en',
    );

    const workbook = XLSX.read(payload.buffer, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets.Balance, { header: 1 });

    expect(rows[0][0]).toBe('Balance sheet as of 2026-04-02');
    expect(rows[2][0]).toContain('Assets');
    expect(rows[2][2]).toContain('Liabilities');
    expect(rows[rows.length - 2][0]).toBe('Total');
    expect(rows[rows.length - 1][0]).toBe('Difference');
  });

  describe('currencies', () => {
    const cashLeaf = {
      id: 'asset-cash',
      code: 'ASSET_CASH',
      name: 'Cash',
      accountType: BalanceAccountType.ASSET,
      subType: BalanceAccountSubType.CASH,
      isEditable: false,
      isAutoComputed: true,
      isExpandable: false,
      position: 0,
      parentId: null,
      createdAt: new Date(),
    };
    const fixedLeaf = {
      ...cashLeaf,
      id: 'asset-fixed',
      code: 'ASSET_FIXED',
      name: 'Fixed',
      subType: BalanceAccountSubType.NON_CURRENT_ASSET,
      isEditable: true,
      isAutoComputed: false,
      position: 1,
    };

    beforeEach(() => {
      balanceAccountRepository.count.mockResolvedValue(2);
      balanceAccountRepository.find.mockResolvedValue([cashLeaf, fixedLeaf]);
      vi.spyOn(service as any, 'getRetainedEarnings').mockResolvedValue(new Map());
    });

    it('converts cash and snapshots into the workspace currency at the report date', async () => {
      vi
        .spyOn(service as any, 'getAutoComputedCashBalance')
        .mockResolvedValue(new Map([['KZT', 1000], ['USD', 10]]));
      vi
        .spyOn(service as any, 'getLatestSnapshotMap')
        .mockResolvedValue(new Map([['asset-fixed', { amount: '20', currency: 'EUR' }]]));
      exchangeRatesService.getRateOrNull.mockImplementation(async (from: string) =>
        from === 'USD' ? 450 : 500,
      );

      const result = await service.getBalanceSheet('ws-1', '2026-02-15');

      expect(result.assets.total).toBe(1000 + 10 * 450 + 20 * 500);
      expect(result.missingRates).toEqual([]);
      expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('USD', 'KZT', '2026-02-15', 'ws-1');
      expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('EUR', 'KZT', '2026-02-15', 'ws-1');
    });

    it('leaves out an amount without a rate instead of counting it 1:1', async () => {
      vi
        .spyOn(service as any, 'getAutoComputedCashBalance')
        .mockResolvedValue(new Map([['KZT', 1000], ['CHF', 10]]));
      vi.spyOn(service as any, 'getLatestSnapshotMap').mockResolvedValue(new Map());
      exchangeRatesService.getRateOrNull.mockResolvedValue(null);

      const result = await service.getBalanceSheet('ws-1', '2026-02-15');

      expect(result.assets.total).toBeNull();
      expect(result.missingRates).toEqual(['CHF']);
    });

    it('lists the currencies of account rows left out of cash or debts for want of their day rate', async () => {
      vi.spyOn(service as any, 'getLatestSnapshotMap').mockResolvedValue(new Map());
      vi.spyOn(service, 'getCashSeries').mockImplementation(async (_ws, dates, _scope, missing) => {
        missing?.set('JPY', '2026-01-10');
        return new Map(dates.map(date => [date, new Map([['KZT', 1000]])]));
      });
      vi.spyOn(service, 'getDebtSeries').mockImplementation(
        async (_ws, dates, _scope, missing) => {
          missing?.set('GBP', '2026-01-10');
          const owed = new Map(dates.map(date => [date, new Map<string, number>()]));
          return { total: owed, cards: owed, credit: owed };
        },
      );

      const result = await service.getBalanceSheet('ws-1', '2026-02-15');

      expect(result.assets.total).toBeNull();
      expect(result.missingRates).toEqual(['GBP', 'JPY']);
    });

    it('leaves cash unknown while a card whose balance has no rate may hold some of it (#1984)', async () => {
      vi.spyOn(service as any, 'getLatestSnapshotMap').mockResolvedValue(new Map());
      vi.spyOn(service, 'getCashSeries').mockImplementation(async (_ws, dates) =>
        new Map(dates.map(date => [date, new Map([['KZT', 1000]])])),
      );
      vi.spyOn(service, 'getDebtSeries').mockImplementation(async (_ws, dates, _scope, missing) => {
        missing?.set('GBP', '2026-01-10');
        const none = new Map(dates.map(date => [date, new Map<string, number>()]));
        const held = new Map(dates.map(date => [date, new Map([['KZT', 50]])]));
        return { total: none, cards: none, credit: held };
      });

      const result = await service.getBalanceSheet('ws-1', '2026-02-15');
      const cash = result.assets.sections.find(section => section.code === 'ASSET_CASH');

      expect(cash).toBeDefined();
      expect(cash?.amount).toBeNull();
      expect(result.missingRates).toEqual(['GBP']);
    });
  });

  it('counts only confirmed transactions in retained earnings', async () => {
    const builder = queryBuilderReturning([{ currency: 'KZT', totalCredit: '500', totalDebit: '100' }]);
    transactionRepository.createQueryBuilder.mockReturnValue(builder);

    const earnings = await (service as any).getRetainedEarnings('ws-1', '2026-02-28');

    expect(earnings).toEqual(new Map([['KZT', 400]]));
    expect(builder.andWhere).toHaveBeenCalledWith('transaction.isVerified = true');
  });

  describe('getCashSeries', () => {
    it('keeps wallet balances per currency and skips rows of trashed statements', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-kzt', initialBalance: '100', currency: 'KZT' },
        { id: 'w-usd', initialBalance: '5', currency: 'usd' },
      ]);
      const builder = queryBuilderReturning([
        { walletId: 'w-kzt', date: '2026-01-10', currency: 'KZT', credit: '50', debit: '20' },
        { walletId: 'w-usd', date: '2026-02-10', currency: 'USD', credit: '0', debit: '2' },
      ]);
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(builder)
        .mockReturnValue(queryBuilderReturning([]));
      statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));

      const series = await service.getCashSeries('ws-1', ['2026-01-31', '2026-02-28']);

      expect(series.get('2026-01-31')).toEqual(new Map([['KZT', 130], ['USD', 5]]));
      expect(series.get('2026-02-28')).toEqual(new Map([['KZT', 130], ['USD', 3]]));
      expect(builder.andWhere).toHaveBeenCalledWith(
        '(transaction.statementId IS NULL OR statement.deletedAt IS NULL)',
      );
      // Unconfirmed rows wait in Review and move no balance.
      expect(builder.andWhere).toHaveBeenCalledWith('transaction.isVerified = true');
    });

    it('adds the banks no account holds to the accounts, and leaves debts out', async () => {
      // Creating the first account must not drop every other bank from cash.
      walletRepository.find.mockResolvedValue([{ id: 'w-eur', initialBalance: '40', currency: 'EUR' }]);
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-eur', date: '2026-01-05', currency: 'EUR', credit: '10', debit: '0' },
          ]),
        )
        .mockReturnValue(queryBuilderReturning([]));
      const statements = queryBuilderReturning([
        { bankName: 'bank', accountNumber: 'B', currency: 'EUR', balanceEnd: '200', date: '2026-01-20' },
      ]);
      statementRepository.createQueryBuilder.mockReturnValue(statements);

      const series = await service.getCashSeries('ws-1', ['2026-01-31']);

      expect(series.get('2026-01-31')).toEqual(new Map([['EUR', 250]]));
      expect(statements.andWhere).toHaveBeenCalledWith('statement.walletId IS NULL');
      const where = walletRepository.find.mock.calls[0][0].where;
      expect(where.type).toEqual(Not(In(['credit_card', 'loan'])));
    });

    it('reads what a credit card owes as a positive debt', async () => {
      walletRepository.find.mockResolvedValue([{ id: 'w-card', initialBalance: '-50', currency: 'EUR' }]);
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-card', date: '2026-01-05', currency: 'EUR', credit: '0', debit: '30' },
          ]),
        )
        .mockReturnValue(queryBuilderReturning([]));

      const { total } = await service.getDebtSeries('ws-1', ['2026-01-31']);

      expect(total.get('2026-01-31')).toEqual(new Map([['EUR', 80]]));
      expect(walletRepository.find.mock.calls[0][0].where.type).toEqual(In(['credit_card', 'loan']));
    });

    it('reads only the accounts that count when net worth asks, and every account otherwise', async () => {
      walletRepository.find.mockResolvedValue([]);
      statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));

      await service.getCashSeries('ws-1', ['2026-01-31']);
      await service.getCashSeries('ws-1', ['2026-01-31'], NET_WORTH_SCOPE);
      await service.getDebtSeries('ws-1', ['2026-01-31']);
      await service.getDebtSeries('ws-1', ['2026-01-31'], NET_WORTH_SCOPE);

      const wheres = walletRepository.find.mock.calls.map(call => call[0].where);
      expect(wheres.map(where => where.includeInNetWorth)).toEqual([undefined, true, undefined, true]);
      // The scope narrows the accounts; it never widens them past the workspace or the archive.
      for (const where of wheres) {
        expect(where).toMatchObject({ workspaceId: 'ws-1', isActive: true });
      }
    });

    it('counts as left out only the accounts net worth would otherwise read', async () => {
      // Cash and debts both read every active account of the workspace, whoever created it.
      walletRepository.find.mockImplementation(async ({ where }: { where: { type: unknown } }) =>
        JSON.stringify(where.type) === JSON.stringify(Not(In(['credit_card', 'loan'])))
          ? [{ id: 'w-held' }]
          : [{ id: 'w-loan' }],
      );

      await expect(service.walletsLeftOutOfNetWorth('ws-1')).resolves.toEqual(['w-held', 'w-loan']);

      const wheres = walletRepository.find.mock.calls.map(call => call[0].where);
      const [cash, debts] = wheres;
      expect(wheres).toHaveLength(2);
      expect(cash).toEqual({
        type: Not(In(['credit_card', 'loan'])),
        workspaceId: 'ws-1',
        isActive: true,
        includeInNetWorth: false,
      });
      expect(debts).toEqual({
        type: In(['credit_card', 'loan']),
        workspaceId: 'ws-1',
        isActive: true,
        includeInNetWorth: false,
      });
    });

    it("values a row in another currency in its account's currency at its own day's rate", async () => {
      // The Accounts page way: 110 USD on a day EUR/USD = 1.10 is 100 EUR, for good.
      const opened = 1000;
      const spentUsd = 110;
      const usdPerEur = 1.1;
      walletRepository.find.mockResolvedValue([
        { id: 'w-eur', initialBalance: String(opened), currency: 'EUR' },
      ]);
      exchangeRatesService.getRateOrNull.mockImplementation(async (from: string, to: string) =>
        from === 'USD' && to === 'EUR' ? 1 / usdPerEur : null,
      );
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-eur', date: '2026-01-10', currency: 'USD', credit: '0', debit: String(spentUsd) },
            // No rate for this one: left out, never added 1:1.
            { walletId: 'w-eur', date: '2026-01-11', currency: 'JPY', credit: '0', debit: '5000' },
          ]),
        )
        .mockReturnValue(queryBuilderReturning([]));
      statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));

      const missing = new Map<string, string>();
      const series = await service.getCashSeries('ws-1', ['2026-01-31'], {}, missing);

      expect(series.get('2026-01-31')?.get('EUR')).toBeCloseTo(opened - spentUsd / usdPerEur, 6);
      expect([...(series.get('2026-01-31')?.keys() ?? [])]).toEqual(['EUR']);
      // Left out, but said so: the page lists the currency it had no rate for.
      expect([...missing.keys()]).toEqual(['JPY']);
      expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('USD', 'EUR', '2026-01-10', 'ws-1');
    });

    it('moves a transfer leg in another currency back by what its row added', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-a', initialBalance: '1000', currency: 'EUR' },
        { id: 'w-b', initialBalance: '0', currency: 'EUR' },
      ]);
      exchangeRatesService.getRateOrNull.mockImplementation(async (from: string, to: string) =>
        from === 'USD' && to === 'EUR' ? 1 / 1.1 : null,
      );
      // 110 USD leave account A on the 10th (100 EUR that day) and 100 EUR land in B on the 12th.
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-a', date: '2026-01-10', currency: 'USD', credit: '0', debit: '110' },
            { walletId: 'w-b', date: '2026-01-12', currency: 'EUR', credit: '100', debit: '0' },
          ]),
        )
        .mockReturnValueOnce(
          queryBuilderReturning([
            { pairId: 'p-1', walletId: 'w-a', date: '2026-01-10', currency: 'USD', credit: '0', debit: '110' },
            { pairId: 'p-1', walletId: 'w-b', date: '2026-01-12', currency: 'EUR', credit: '100', debit: '0' },
          ]),
        );
      statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));

      const series = await service.getCashSeries('ws-1', ['2026-01-09', '2026-01-11', '2026-01-13']);

      for (const amounts of series.values()) {
        expect([...amounts.keys()]).toEqual(['EUR']);
        expect(amounts.get('EUR')).toBeCloseTo(1000, 6);
      }
    });

    it('moves a later foreign leg back by what its row added, rows and legs not one-to-one', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-usd', initialBalance: '1000', currency: 'USD' },
        { id: 'w-eur', initialBalance: '0', currency: 'EUR' },
      ]);
      exchangeRatesService.getRateOrNull.mockImplementation(
        async (from: string, to: string, date: string) =>
          from === 'USD' && to === 'EUR' && date === '2026-01-10' ? 1 / 1.2 : null,
      );
      // A card payment of 10 USD with no pair, then 120 USD sent on the 8th
      // that lands in the euro account, still in dollars, on the 10th (100 EUR that day).
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-usd', date: '2026-01-05', currency: 'USD', credit: '0', debit: '10' },
            { walletId: 'w-usd', date: '2026-01-08', currency: 'USD', credit: '0', debit: '120' },
            { walletId: 'w-eur', date: '2026-01-10', currency: 'USD', credit: '120', debit: '0' },
          ]),
        )
        .mockReturnValueOnce(
          queryBuilderReturning([
            { pairId: 'p-1', walletId: 'w-usd', date: '2026-01-08', currency: 'USD', credit: '0', debit: '120' },
            { pairId: 'p-1', walletId: 'w-eur', date: '2026-01-10', currency: 'USD', credit: '120', debit: '0' },
          ]),
        );
      statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));

      const series = await service.getCashSeries('ws-1', ['2026-01-07', '2026-01-09', '2026-01-11']);

      const at = (date: string) => Object.fromEntries(series.get(date) ?? new Map());
      expect(at('2026-01-07')).toEqual({ USD: 990, EUR: 0 });
      // From the day the money left it is in the euro account, at the rate of the day it landed.
      for (const date of ['2026-01-09', '2026-01-11']) {
        expect(at(date).USD).toBeCloseTo(870, 6);
        expect(at(date).EUR).toBeCloseTo(100, 6);
      }
    });

    it("converts a row at its own local day's rate east of UTC", async () => {
      const zone = process.env.TZ;
      process.env.TZ = 'Asia/Almaty';
      try {
        walletRepository.find.mockResolvedValue([
          { id: 'w-eur', initialBalance: '0', currency: 'EUR' },
        ]);
        exchangeRatesService.getRateOrNull.mockImplementation(
          async (_from: string, _to: string, date: string) => (date === '2026-01-10' ? 0.9 : null),
        );
        transactionRepository.createQueryBuilder
          .mockReturnValueOnce(
            queryBuilderReturning([
              // A raw `date` column: local midnight, the day before in UTC.
              { walletId: 'w-eur', date: new Date(2026, 0, 10), currency: 'USD', credit: '0', debit: '10' },
            ]),
          )
          .mockReturnValue(queryBuilderReturning([]));
        statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));

        const series = await service.getCashSeries('ws-1', ['2026-01-31']);

        expect(exchangeRatesService.getRateOrNull).toHaveBeenCalledWith('USD', 'EUR', '2026-01-10', 'ws-1');
        // 10 USD at that day's 0.9, not left out for want of the day before's rate.
        expect(series.get('2026-01-31')?.get('EUR')).toBeCloseTo(-9, 6);
      } finally {
        process.env.TZ = zone;
      }
    });

    it('places a row on its own local day east of UTC, not the day before', async () => {
      const zone = process.env.TZ;
      process.env.TZ = 'Asia/Jerusalem';
      try {
        walletRepository.find.mockResolvedValue([
          { id: 'w-a', initialBalance: '100', currency: 'EUR' },
          { id: 'w-b', initialBalance: '0', currency: 'EUR' },
        ]);
        // Raw `date` columns: local midnight, the day before in UTC.
        const sentOn = new Date(2026, 0, 10);
        const landedOn = new Date(2026, 0, 12);
        transactionRepository.createQueryBuilder
          .mockReturnValueOnce(
            queryBuilderReturning([
              { walletId: 'w-a', date: new Date(2026, 0, 5), currency: 'EUR', credit: '0', debit: '10' },
              { walletId: 'w-a', date: sentOn, currency: 'EUR', credit: '0', debit: '30' },
              { walletId: 'w-b', date: landedOn, currency: 'EUR', credit: '30', debit: '0' },
            ]),
          )
          .mockReturnValueOnce(
            queryBuilderReturning([
              { pairId: 'p-1', walletId: 'w-a', date: sentOn, currency: 'EUR', credit: '0', debit: '30' },
              { pairId: 'p-1', walletId: 'w-b', date: landedOn, currency: 'EUR', credit: '30', debit: '0' },
            ]),
          );
        statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));

        const series = await service.getCashSeries('ws-1', ['2026-01-04', '2026-01-05', '2026-01-11']);

        expect(series.get('2026-01-04')).toEqual(new Map([['EUR', 100]]));
        expect(series.get('2026-01-05')).toEqual(new Map([['EUR', 90]]));
        // The transfer is one event: nothing missing between its legs.
        expect(series.get('2026-01-11')).toEqual(new Map([['EUR', 90]]));
      } finally {
        process.env.TZ = zone;
      }
    });

    it('keeps a transfer from a loan to a card one event in the debts and their card part', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-card', initialBalance: '-500', currency: 'EUR', type: 'credit_card' },
        { id: 'w-loan', initialBalance: '-1000', currency: 'EUR', type: 'loan' },
      ]);
      // 300 EUR drawn on the loan on the 8th pay the card down on the 10th.
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-loan', date: '2026-01-08', currency: 'EUR', credit: '0', debit: '300' },
            { walletId: 'w-card', date: '2026-01-10', currency: 'EUR', credit: '300', debit: '0' },
          ]),
        )
        .mockReturnValueOnce(
          queryBuilderReturning([
            { pairId: 'p-1', walletId: 'w-loan', date: '2026-01-08', currency: 'EUR', credit: '0', debit: '300' },
            { pairId: 'p-1', walletId: 'w-card', date: '2026-01-10', currency: 'EUR', credit: '300', debit: '0' },
          ]),
        );

      const { total, cards } = await service.getDebtSeries('ws-1', ['2026-01-07', '2026-01-09', '2026-01-11']);

      for (const date of ['2026-01-07', '2026-01-09', '2026-01-11']) {
        expect(total.get(date)).toEqual(new Map([['EUR', 1500]]));
      }
      expect(cards.get('2026-01-07')).toEqual(new Map([['EUR', 500]]));
      expect(cards.get('2026-01-09')).toEqual(new Map([['EUR', 200]]));
      expect(cards.get('2026-01-11')).toEqual(new Map([['EUR', 200]]));
      // One walk: the card rows are read once, with the loan's.
      expect(transactionRepository.createQueryBuilder).toHaveBeenCalledTimes(2);
    });

    it('never nets a card paid past zero against what another card owes (#1984)', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-paid', initialBalance: '50', currency: 'EUR', type: 'credit_card' },
        { id: 'w-owing', initialBalance: '-200', currency: 'EUR', type: 'credit_card' },
      ]);
      // 250 EUR paid into the owing card on the 10th takes it 50 past zero too.
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-owing', date: '2026-01-10', currency: 'EUR', credit: '250', debit: '0' },
          ]),
        )
        .mockReturnValueOnce(queryBuilderReturning([]));

      const { total, cards, credit } = await service.getDebtSeries('ws-1', ['2026-01-09', '2026-01-11']);

      expect(total.get('2026-01-09')).toEqual(new Map([['EUR', 200]]));
      expect(cards.get('2026-01-09')).toEqual(new Map([['EUR', 200]]));
      expect(credit.get('2026-01-09')).toEqual(new Map([['EUR', 50]]));
      expect(total.get('2026-01-11')).toEqual(new Map([['EUR', 0]]));
      expect(credit.get('2026-01-11')).toEqual(new Map([['EUR', 100]]));
    });

    it('keeps the cents of debts that stay owed exactly as cards plus loans add up (#1984)', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-card', initialBalance: '-338.168', currency: 'EUR', type: 'credit_card' },
        { id: 'w-loan', initialBalance: '-1616.273', currency: 'EUR', type: 'loan' },
      ]);
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-loan', date: '2026-01-10', currency: 'EUR', credit: '0', debit: '60.988' },
          ]),
        )
        .mockReturnValueOnce(queryBuilderReturning([]));

      const { total } = await service.getDebtSeries('ws-1', ['2026-01-11']);

      // The cards' sum and the loans' sum, each kept as rows come, then added:
      // a single running sum of clamped changes lands on 2015.4289999999999.
      expect(total.get('2026-01-11')?.get('EUR')).toBe(-(-338.168 + (-1616.273 + -60.988)));
      expect(total.get('2026-01-11')?.get('EUR')).toBe(2015.429);
    });

    it('moves a card payment from a checking account to the day the money left (#1861)', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-card', initialBalance: '-1200', currency: 'ILS', type: 'credit_card' },
      ]);
      // Checking sent 1,200 on the 10th; the card posted it on the 12th. The
      // checking leg is in the cash walk, so this walk sees only the card's.
      const cardLeg = { walletId: 'w-card', date: '2026-01-12', currency: 'ILS', credit: '1200', debit: '0' };
      const legs = queryBuilderReturning([{ ...cardLeg, pairId: 'p-1', start: '2026-01-10' }]);
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(queryBuilderReturning([cardLeg]))
        .mockReturnValueOnce(legs);

      const { total } = await service.getDebtSeries('ws-1', ['2026-01-09', '2026-01-10', '2026-01-11']);

      expect(total.get('2026-01-09')?.get('ILS')).toBe(1200);
      // Paid off the day cash fell, or net worth dips by 1,200 for two days.
      expect(total.get('2026-01-10')?.get('ILS')).toBeCloseTo(0, 6);
      expect(total.get('2026-01-11')?.get('ILS')).toBeCloseTo(0, 6);
      // The pair's first day is read over every leg, not only this walk's accounts.
      expect(legs.addSelect).toHaveBeenCalledWith(
        expect.stringContaining('MIN(leg.transaction_date)'),
        'start',
      );
      // Only counted legs set the day: a duplicate, pending or trashed earlier copy never does.
      const start = legs.addSelect.mock.calls.find((call: unknown[]) => call[1] === 'start')?.[0];
      expect(start).toContain('leg.workspace_id');
      expect(start).toContain('leg.is_duplicate = false');
      expect(start).toContain('leg.is_pending = false');
      expect(start).toContain('trashed.deleted_at IS NOT NULL');
    });

    it('holds a transfer whose legs post on different days at one date', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-a', initialBalance: '1000', currency: 'KZT' },
        { id: 'w-b', initialBalance: '0', currency: 'KZT' },
      ]);
      // The money leaves on the 10th and lands on the 12th: two days in which
      // the old walk showed it as simply gone.
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-a', date: '2026-01-10', currency: 'KZT', credit: '0', debit: '300' },
            { walletId: 'w-b', date: '2026-01-12', currency: 'KZT', credit: '300', debit: '0' },
          ]),
        )
        .mockReturnValueOnce(
          queryBuilderReturning([
            { pairId: 'p-1', walletId: 'w-a', date: '2026-01-10', currency: 'KZT', credit: '0', debit: '300' },
            { pairId: 'p-1', walletId: 'w-b', date: '2026-01-12', currency: 'KZT', credit: '300', debit: '0' },
          ]),
        );

      statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));
      const series = await service.getCashSeries('ws-1', [
        '2026-01-09',
        '2026-01-10',
        '2026-01-11',
        '2026-01-12',
        '2026-01-13',
      ]);

      expect([...series.values()].map(amounts => amounts.get('KZT'))).toEqual([
        1000, 1000, 1000, 1000, 1000,
      ]);
    });

    it('leaves a reimbursement alone: the money really was out for those days', async () => {
      walletRepository.find.mockResolvedValue([
        { id: 'w-a', initialBalance: '1000', currency: 'KZT' },
      ]);
      const legs = queryBuilderReturning([]);
      transactionRepository.createQueryBuilder
        .mockReturnValueOnce(
          queryBuilderReturning([
            { walletId: 'w-a', date: '2026-01-10', currency: 'KZT', credit: '0', debit: '300' },
            { walletId: 'w-a', date: '2026-01-12', currency: 'KZT', credit: '300', debit: '0' },
          ]),
        )
        .mockReturnValueOnce(legs);

      statementRepository.createQueryBuilder.mockReturnValue(queryBuilderReturning([]));
      const series = await service.getCashSeries('ws-1', ['2026-01-11', '2026-01-12']);

      expect(series.get('2026-01-11')).toEqual(new Map([['KZT', 700]]));
      expect(series.get('2026-01-12')).toEqual(new Map([['KZT', 1000]]));
      // Only transfers are one event; the query must say so.
      expect(legs.andWhere).toHaveBeenCalledWith(expect.stringContaining('transferPairKind'), {
        kind: 'transfer',
      });
    });

    it('sums the latest live statement of each bank account', async () => {
      walletRepository.find.mockResolvedValue([]);
      const builder = queryBuilderReturning([
        { bankName: 'bank', accountNumber: 'A', currency: 'EUR', balanceEnd: '100', date: '2026-01-31' },
        { bankName: 'bank', accountNumber: 'B', currency: 'KZT', balanceEnd: '7000', date: '2026-01-31' },
        { bankName: 'bank', accountNumber: 'A', currency: 'EUR', balanceEnd: '150', date: '2026-02-28' },
      ]);
      statementRepository.createQueryBuilder.mockReturnValue(builder);

      const series = await service.getCashSeries('ws-1', ['2026-02-01', '2026-03-01']);

      expect(series.get('2026-02-01')).toEqual(new Map([['EUR', 100], ['KZT', 7000]]));
      expect(series.get('2026-03-01')).toEqual(new Map([['EUR', 150], ['KZT', 7000]]));
      expect(builder.andWhere).toHaveBeenCalledWith('statement.deletedAt IS NULL');
    });
  });

  describe('applyPersonalLayout', () => {
    const accounting = [
      { id: 'a-nc', code: 'ASSET_NON_CURRENT', parentId: null, workspaceId: 'ws-1' },
      { id: 'a-fixed', code: 'ASSET_FIXED', parentId: 'a-nc', workspaceId: 'ws-1' },
      { id: 'a-cash', code: 'ASSET_CASH', parentId: null, workspaceId: 'ws-1' },
      { id: 'l-borrowed', code: 'LIABILITY_BORROWED', parentId: null, workspaceId: 'ws-1' },
      { id: 'l-car', code: 'CUSTOM_CAR_LOAN', parentId: 'l-borrowed', workspaceId: 'ws-1' },
    ];

    beforeEach(() => {
      workspaceRepository.findOne.mockResolvedValue({
        currency: 'KZT',
        settings: { profile: 'home' },
      });
      // Non-zero: the workspace is already seeded with the accounting chart.
      balanceAccountRepository.count.mockResolvedValue(accounting.length);
      balanceAccountRepository.find.mockResolvedValue(accounting);
      balanceAccountRepository.save.mockImplementation(async (input: any) => ({
        ...input,
        id: `acc-${input.code}`,
      }));
    });

    it('refuses to lay a business workspace out as a household', async () => {
      workspaceRepository.findOne.mockResolvedValue({ currency: 'KZT', settings: {} });

      await expect(layout.applyPersonalLayout('user-1', 'ws-1')).rejects.toThrow(
        BadRequestException,
      );
      expect(balanceAccountRepository.update).not.toHaveBeenCalled();
    });

    it('moves an accounting line under a household section instead of deleting it', async () => {
      await layout.applyPersonalLayout('user-1', 'ws-1');

      // Fixed assets keep their name, their history and their value; only the
      // heading above them changes.
      expect(balanceAccountRepository.update).toHaveBeenCalledWith(
        { id: 'a-fixed', workspaceId: 'ws-1' },
        expect.objectContaining({ parentId: 'acc-ASSET_OTHER' }),
      );
      // A debt under "borrowed capital" becomes a debt under "loans".
      expect(balanceAccountRepository.update).toHaveBeenCalledWith(
        { id: 'l-car', workspaceId: 'ws-1' },
        { parentId: 'acc-LIABILITY_LOANS' },
      );
    });

    it('adds only the household sections the workspace does not already have', async () => {
      await layout.applyPersonalLayout('user-1', 'ws-1');

      const created = balanceAccountRepository.save.mock.calls.map((call: any[]) => call[0].code);
      expect(created).not.toContain('ASSET_CASH');
      expect(created).toEqual(expect.arrayContaining(['ASSET_REAL_ESTATE', 'LIABILITY_MORTGAGE']));
    });

    it('clears away an accounting heading once nothing hangs under it', async () => {
      balanceAccountRepository.count.mockImplementation(async ({ where }: any) =>
        where.parentId ? 0 : accounting.length,
      );

      await layout.applyPersonalLayout('user-1', 'ws-1');

      expect(balanceAccountRepository.delete).toHaveBeenCalledWith({
        id: 'a-nc',
        workspaceId: 'ws-1',
      });
    });

    it('keeps an accounting heading that still has something under it', async () => {
      balanceAccountRepository.count.mockImplementation(async ({ where }: any) =>
        where.parentId ? 1 : accounting.length,
      );

      await layout.applyPersonalLayout('user-1', 'ws-1');

      expect(balanceAccountRepository.delete).not.toHaveBeenCalled();
    });

    it('takes the accounting wording off the lines both charts share', async () => {
      balanceAccountRepository.find.mockResolvedValue([
        { id: 'a-cash', code: 'ASSET_CASH', name: 'III. Деньги', nameEn: 'III. Cash', nameKk: null, parentId: null, position: 2, workspaceId: 'ws-1' },
      ]);

      await layout.applyPersonalLayout('user-1', 'ws-1');

      expect(balanceAccountRepository.update).toHaveBeenCalledWith(
        { id: 'a-cash', workspaceId: 'ws-1' },
        expect.objectContaining({ name: 'Деньги', nameEn: 'Cash', position: 0 }),
      );
    });

    it('changes nothing the second time it is run', async () => {
      balanceAccountRepository.find.mockResolvedValue(
        PERSONAL_BALANCE_ACCOUNTS.map(definition => ({
          id: `acc-${definition.code}`,
          code: definition.code,
          name: definition.name,
          nameEn: definition.nameEn,
          nameKk: definition.nameKk,
          position: definition.position,
          parentId: definition.parentCode ? `acc-${definition.parentCode}` : null,
          workspaceId: 'ws-1',
        })),
      );

      const result = await layout.applyPersonalLayout('user-1', 'ws-1');

      expect(result).toEqual({ moved: 0 });
      expect(balanceAccountRepository.save).not.toHaveBeenCalled();
      expect(balanceAccountRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('account history', () => {
    const editableAccount = { id: 'acc-1', code: 'ASSET_FIXED', workspaceId: 'ws-1', isEditable: true };

    it('lists every value entered for the account, oldest first', async () => {
      balanceAccountRepository.findOne.mockResolvedValue(editableAccount);
      balanceSnapshotRepository.find.mockResolvedValue([
        { snapshotDate: '2026-01-10', amount: '1000.00', currency: 'KZT' },
        { snapshotDate: '2026-02-10', amount: '1250.50', currency: 'KZT' },
      ]);

      const points = await history.getAccountHistory('ws-1', 'acc-1');

      expect(points).toEqual([
        { date: '2026-01-10', amount: 1000, currency: 'KZT' },
        { date: '2026-02-10', amount: 1250.5, currency: 'KZT' },
      ]);
      expect(balanceSnapshotRepository.find).toHaveBeenCalledWith({
        where: { workspaceId: 'ws-1', accountId: 'acc-1' },
        order: { snapshotDate: 'ASC' },
      });
    });

    it('does not show the history of an account in another workspace', async () => {
      balanceAccountRepository.findOne.mockResolvedValue(null);

      await expect(history.getAccountHistory('ws-1', 'acc-of-ws-2')).rejects.toThrow(
        'Balance account not found',
      );
      expect(balanceSnapshotRepository.find).not.toHaveBeenCalled();
    });

    it('takes a wrong day out and writes it to the audit', async () => {
      balanceAccountRepository.findOne.mockResolvedValue(editableAccount);
      const snapshot = { id: 's-1', snapshotDate: '2026-01-10', amount: '0.00', currency: 'KZT' };
      balanceSnapshotRepository.findOne.mockResolvedValue(snapshot);

      const result = await history.deleteSnapshot('user-1', 'ws-1', 'acc-1', '2026-01-10');

      expect(result).toEqual({ deleted: true });
      expect(balanceSnapshotRepository.remove).toHaveBeenCalledWith(snapshot);
      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'delete',
          meta: expect.objectContaining({ kind: 'balance_snapshot', snapshotDate: '2026-01-10' }),
        }),
      );
    });

    it('treats deleting a day that holds nothing as already done', async () => {
      balanceAccountRepository.findOne.mockResolvedValue(editableAccount);
      balanceSnapshotRepository.findOne.mockResolvedValue(null);

      const result = await history.deleteSnapshot('user-1', 'ws-1', 'acc-1', '2026-01-10');

      expect(result).toEqual({ deleted: false });
      expect(balanceSnapshotRepository.remove).not.toHaveBeenCalled();
      expect(auditService.createEvent).not.toHaveBeenCalled();
    });

    it('imports a history and lets the last row win a repeated day', async () => {
      balanceAccountRepository.findOne.mockResolvedValue(editableAccount);
      balanceSnapshotRepository.findOne.mockResolvedValue(null);

      const result = await history.importAccountHistory('user-1', 'ws-1', 'acc-1', [
        { date: '2026-01-10', amount: 1000 },
        { date: '2026-02-10', amount: 1250.5, currency: 'EUR' },
        { date: '2026-01-10', amount: 1100 },
      ]);

      expect(result).toEqual({ imported: 2 });
      const saved = balanceSnapshotRepository.save.mock.calls.map((call: any[]) => call[0]);
      expect(saved).toEqual([
        expect.objectContaining({ snapshotDate: '2026-01-10', amount: 1100, currency: 'KZT' }),
        expect.objectContaining({ snapshotDate: '2026-02-10', amount: 1250.5, currency: 'EUR' }),
      ]);
    });

    it('stores the code a currency sign, word or lower-case code stands for', async () => {
      balanceAccountRepository.findOne.mockResolvedValue(editableAccount);
      balanceSnapshotRepository.findOne.mockResolvedValue(null);
      const amount = 900;
      const written = ['₽', 'руб.', '€', 'rub', ' usd ', 'XAU', '$', 'Rs.'];

      await history.importAccountHistory(
        'user-1',
        'ws-1',
        'acc-1',
        written.map((currency, index) => ({ date: `2026-03-${10 + index}`, amount, currency })),
      );

      const saved = balanceSnapshotRepository.save.mock.calls.map((call: any[]) => call[0].currency);
      expect(saved).toEqual(['RUB', 'RUB', 'EUR', 'RUB', 'USD', 'XAU', 'USD', 'INR']);
    });

    it('reads a sign several currencies share as the workspace currency when it is one of them', async () => {
      balanceAccountRepository.findOne.mockResolvedValue(editableAccount);
      balanceSnapshotRepository.findOne.mockResolvedValue(null);
      const written = ['$', '$', 'руб.', 'Rs', 'rs.', '£', '£', '€'];
      const own = ['CAD', 'UYU', 'BYN', 'PKR', 'MUR', 'EGP', 'GIP', 'CAD'];
      for (const [index, currency] of written.entries()) {
        workspaceRepository.findOne.mockResolvedValueOnce({ currency: own[index] });
        await history.importAccountHistory('user-1', 'ws-1', 'acc-1', [
          { date: '2026-04-10', amount: 900, currency },
        ]);
      }

      const saved = balanceSnapshotRepository.save.mock.calls.map((call: any[]) => call[0].currency);
      expect(saved).toEqual(['CAD', 'UYU', 'BYN', 'PKR', 'MUR', 'EGP', 'GIP', 'EUR']);
    });

    it('refuses to import onto a line the sheet computes for itself', async () => {
      balanceAccountRepository.findOne.mockResolvedValue({ ...editableAccount, isEditable: false });

      await expect(
        history.importAccountHistory('user-1', 'ws-1', 'acc-1', [
          { date: '2026-01-10', amount: 1000 },
        ]),
      ).rejects.toThrow(BadRequestException);
      expect(balanceSnapshotRepository.save).not.toHaveBeenCalled();
    });
  });

  it('rejects updates for non-editable accounts', async () => {
    balanceAccountRepository.findOne.mockResolvedValue({
      id: 'account-id',
      workspaceId: 'ws-1',
      isEditable: false,
      code: 'ASSET_CASH',
    });

    await expect(
      service.updateSnapshot('user-1', 'ws-1', {
        accountId: 'account-id',
        amount: 123.45,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('upserts editable snapshot and writes audit event', async () => {
    balanceAccountRepository.findOne.mockResolvedValue({
      id: 'asset-fixed',
      workspaceId: 'ws-1',
      isEditable: true,
      code: 'ASSET_FIXED',
    });
    balanceSnapshotRepository.findOne.mockResolvedValue(null);

    await service.updateSnapshot('user-1', 'ws-1', {
      accountId: 'asset-fixed',
      amount: 500,
      date: '2026-02-15',
      currency: 'KZT',
    });

    expect(balanceSnapshotRepository.save).toHaveBeenCalled();
    expect(auditService.createEvent).toHaveBeenCalled();
  });
});
