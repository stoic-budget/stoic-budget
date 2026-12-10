import type { Mock } from 'vitest';
import { IsNull, Not } from 'typeorm';
import { createRepoMock } from '../../../helpers/create-repo-mock';
import { AuditAction, EntityType, Severity } from '@/entities/audit-event.entity';
import { TaxReturnStatus } from '@/entities/tax-return.entity';
import { TransactionType } from '@/entities/transaction.entity';
import { TaxReturnsService } from '@/modules/tax/tax-returns.service';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';

describe('TaxReturnsService', () => {
  let service: TaxReturnsService;
  let returnRepo: ReturnType<typeof createRepoMock>;
  let transactionRepo: ReturnType<typeof createRepoMock>;
  let adoption: { getCurrentJurisdiction: Mock };
  let exchangeRates: { getRateOrNull: Mock };
  let auditService: { createEvent: Mock };
  // What the last save wrote: the service answers the row read back after saving.
  let stored: unknown = null;

  const KZ = { id: 'j-kz', code: 'KZ', currency: 'KZT' };

  const tx = (over: Record<string, unknown> = {}) => ({
    id: 'tx-1',
    transactionDate: new Date('2026-02-10'),
    counterpartyName: 'Magnum',
    currency: 'KZT',
    transactionType: TransactionType.EXPENSE,
    taxAmount: '10.71',
    taxNetAmount: '89.29',
    ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    returnRepo = createRepoMock();
    transactionRepo = createRepoMock();
    transactionRepo.find.mockResolvedValue([]);
    // No invoice payment waits for a rate.
    Object.assign(transactionRepo, { manager: { query: vi.fn(async () => []) } });
    returnRepo.findOne.mockResolvedValue(null);
    // Other filed returns: none.
    returnRepo.find.mockResolvedValue([]);
    returnRepo.create.mockImplementation((input: unknown) => input);
    returnRepo.save.mockImplementation(async (input: unknown) => (stored = input));
    Object.assign(returnRepo, { findOneByOrFail: vi.fn(async () => stored) });
    adoption = { getCurrentJurisdiction: vi.fn().mockResolvedValue(KZ) };
    exchangeRates = { getRateOrNull: vi.fn().mockResolvedValue(1) };
    auditService = { createEvent: vi.fn().mockResolvedValue(undefined) };

    service = new TaxReturnsService(
      returnRepo,
      transactionRepo,
      adoption as never,
      exchangeRates as never,
      {} as never,
      auditService as never,
      { emit: vi.fn() } as never,
    );
  });

  describe('computeTotals', () => {
    it('refuses to build a return without a jurisdiction', async () => {
      adoption.getCurrentJurisdiction.mockResolvedValue(null);

      await expect(service.computeTotals('ws-1', '2026-01-01', '2026-03-31')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('counts only counted (confirmed, not duplicate, not transfer, not trashed) transactions', async () => {
      await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

      // Both alternatives (no statement / statement not trashed) count confirmed,
      // non-duplicate, non-transfer rows of this workspace only.
      const where = transactionRepo.find.mock.calls[0][0].where;
      expect(where).toHaveLength(2);
      for (const branch of where) {
        expect(branch).toMatchObject({ isVerified: true, isDuplicate: false, workspaceId: 'ws-1' });
        expect(branch.transferPairId).toEqual(IsNull());
        // `Not(null)` compiles to `!= NULL`, which matches nothing.
        expect(branch.taxAmount).toEqual(Not(IsNull()));
      }
      expect(where[0].statementId).toEqual(IsNull());
      expect(where[1].statement).toEqual({ deletedAt: IsNull() });
    });

    it('splits income into output tax and expense into input tax', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ id: 'a', transactionType: TransactionType.INCOME, taxAmount: '120.00' }),
        tx({ id: 'b', transactionType: TransactionType.EXPENSE, taxAmount: '50.00' }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

      expect(totals.outputTax).toBe(120);
      expect(totals.inputTax).toBe(50);
      expect(totals.netPayable).toBe(70);
      expect(totals.currency).toBe('KZT');
    });

    it('reports a refund as a negative net', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ transactionType: TransactionType.EXPENSE, taxAmount: '90.00' }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');
      expect(totals.netPayable).toBe(-90);
    });

    it('takes a refund from the side its category puts it on (#1128)', async () => {
      // A sale of 1,190, a purchase of 595, and the supplier refunds 238 of it.
      transactionRepo.find.mockResolvedValue([
        tx({ id: 'sale', transactionType: TransactionType.INCOME, category: { type: 'income' }, taxAmount: '190.00', taxNetAmount: '1000.00' }),
        tx({ id: 'buy', category: { type: 'expense' }, taxAmount: '95.00', taxNetAmount: '500.00' }),
        tx({ id: 'refund', transactionType: TransactionType.INCOME, category: { type: 'expense' }, taxAmount: '38.00', taxNetAmount: '200.00' }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

      expect(totals).toMatchObject({ outputTax: 190, inputTax: 57, netPayable: 133 });
      expect(totals.lines.find(line => line.transactionId === 'refund')).toMatchObject({
        direction: 'input',
        taxAmount: -38,
        netAmount: -200,
        taxAmountConverted: -38,
      });
      expect(transactionRepo.find.mock.calls[0][0].relations).toEqual({
        category: true,
        privateCategory: true,
        taxRate: true,
      });
    });

    it('keeps a private refund on the side of the category it had, then redacts it', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ id: 'buy', category: { type: 'expense' }, taxAmount: '95.00' }),
        tx({
          id: 'refund',
          transactionType: TransactionType.INCOME,
          isPrivate: true,
          ownerMemberId: 'member-1',
          category: { type: 'income' },
          privateCategory: { type: 'expense' },
          privateCategoryId: 'cat-supplies',
          taxAmount: '38.00',
        }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

      expect(totals).toMatchObject({ outputTax: 0, inputTax: 57 });
      const line = totals.lines.find(item => item.transactionId === 'refund');
      expect(line).toMatchObject({ direction: 'input', taxAmount: -38 });
      expect(line?.counterparty).not.toBe('Magnum');
    });

    it('lowers the output tax by money refunded to a customer (#1128)', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ id: 'sale', transactionType: TransactionType.INCOME, category: { type: 'income' }, taxAmount: '190.00' }),
        tx({ id: 'buy', category: { type: 'expense' }, taxAmount: '95.00' }),
        tx({ id: 'payback', category: { type: 'income' }, taxAmount: '19.00' }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

      expect(totals).toMatchObject({ outputTax: 171, inputTax: 95, netPayable: 76 });
    });

    it('skips rows carrying no tax', async () => {
      transactionRepo.find.mockResolvedValue([tx({ taxAmount: '0.00' }), tx({ taxAmount: null })]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

      expect(totals.lines).toHaveLength(0);
      expect(totals.netPayable).toBe(0);
    });

    describe('multi-currency', () => {
      it('converts at the rate for the transaction date, not today', async () => {
        transactionRepo.find.mockResolvedValue([
          tx({ currency: 'USD', taxAmount: '10.00', transactionDate: new Date('2026-02-10') }),
        ]);
        exchangeRates.getRateOrNull.mockResolvedValue(500);

        await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

        // Converting at today's rate would make a filed return drift with the
        // market and answer differently every time it was opened.
        const [from, to, date] = exchangeRates.getRateOrNull.mock.calls[0];
        expect(from).toBe('USD');
        expect(to).toBe('KZT');
        expect(date).toEqual(new Date('2026-02-10'));
      });

      it('totals the converted figures', async () => {
        transactionRepo.find.mockResolvedValue([
          tx({ id: 'a', currency: 'USD', taxAmount: '10.00' }),
          tx({ id: 'b', currency: 'KZT', taxAmount: '1000.00' }),
        ]);
        exchangeRates.getRateOrNull.mockResolvedValue(500);

        const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

        expect(totals.inputTax).toBe(6000);
      });

      it('does not call the rate service when the currency already matches', async () => {
        transactionRepo.find.mockResolvedValue([tx({ currency: 'KZT' })]);

        await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

        expect(exchangeRates.getRateOrNull).not.toHaveBeenCalled();
      });

      it('rounds each converted line once so lines and totals agree', async () => {
        transactionRepo.find.mockResolvedValue([
          tx({ id: 'a', currency: 'USD', taxAmount: '10.01' }),
          tx({ id: 'b', currency: 'USD', taxAmount: '10.01' }),
        ]);
        exchangeRates.getRateOrNull.mockResolvedValue(1.115);

        const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');
        const lineSum = totals.lines.reduce((sum, line) => sum + line.taxAmountConverted, 0);

        expect(Number(lineSum.toFixed(2))).toBe(totals.inputTax);
      });
    });

      it('leaves out a row with no rate for its day, and says so', async () => {
        transactionRepo.find.mockResolvedValue([
          tx({ id: 'usd', currency: 'USD', taxAmount: '10.00' }),
          tx({ id: 'kzt', currency: 'KZT', taxAmount: '1000.00' }),
        ]);
        exchangeRates.getRateOrNull.mockResolvedValue(null);

        const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

        // Taking 1 for a missing rate would book $10 of tax as 10 tenge.
        expect(totals.inputTax).toBe(1000);
        expect(totals.lines.map(line => line.transactionId)).toEqual(['kzt']);
        expect(totals.missingRates).toEqual([
          expect.objectContaining({ transactionId: 'usd', date: '2026-02-10', currency: 'USD' }),
        ]);
      });

    it('records the rate used on every line', async () => {
      transactionRepo.find.mockResolvedValue([tx({ currency: 'USD', taxAmount: '10.00' })]);
      exchangeRates.getRateOrNull.mockResolvedValue(500);

      const [line] = (await service.computeTotals('ws-1', '2026-01-01', '2026-03-31')).lines;

      expect(line).toMatchObject({
        currency: 'USD',
        taxAmount: 10,
        exchangeRate: 500,
        taxAmountConverted: 5000,
        direction: 'input',
      });
    });
  });

  describe('getForPeriod', () => {
    it('rejects a period that ends before it starts', async () => {
      await expect(service.getForPeriod('ws-1', '2026-03-31', '2026-01-01')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('returns a filed period untouched instead of recomputing it', async () => {
      const filed = {
        id: 'ret-1',
        status: TaxReturnStatus.FILED,
        outputTax: 999,
        snapshot: [],
      };
      returnRepo.findOne.mockResolvedValue(filed);

      const result = await service.getForPeriod('ws-1', '2026-01-01', '2026-03-31');

      // Recomputing would show figures that differ from the ones submitted.
      // It only carries the rows confirmed since filing (none without a filing time).
      expect(result).toEqual({ ...filed, notInFiledReturn: [] });
      expect(transactionRepo.find).not.toHaveBeenCalled();
    });

    it('recomputes a draft', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ transactionType: TransactionType.INCOME, taxAmount: '42.00' }),
      ]);

      const result = await service.getForPeriod('ws-1', '2026-01-01', '2026-03-31');

      expect(result.status).toBe(TaxReturnStatus.DRAFT);
      expect(Number(result.outputTax)).toBe(42);
    });

    it('writes nothing when a period is only read', async () => {
      returnRepo.save.mockClear();

      await service.getForPeriod('ws-1', '2026-01-01', '2026-03-31');

      expect(returnRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('file', () => {
    const manager = {
      save: vi.fn(async (_entity: unknown, row: unknown) => (stored = row)),
      createQueryBuilder: vi.fn(),
      // The filing lock, the database clock, and the returns read under it.
      query: vi.fn(async (sql: string) =>
        sql.includes('clock_timestamp') ? [{ now: databaseNow }] : [],
      ),
      getRepository: () => returnRepo,
    };
    const databaseNow = new Date('2026-04-10T10:00:00.000Z');

    beforeEach(() => {
      const update = {
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        whereInIds: vi.fn().mockReturnThis(),
        execute: vi.fn().mockResolvedValue({ affected: 1 }),
      };
      manager.save.mockClear();
      manager.createQueryBuilder.mockReturnValue(update);
      returnRepo.manager = {
        transaction: vi.fn(async (cb: (m: unknown) => unknown) => cb(manager)),
      } as never;
    });

    it('refuses to file while a row has no exchange rate', async () => {
      transactionRepo.find.mockResolvedValue([tx({ currency: 'USD' })]);
      exchangeRates.getRateOrNull.mockResolvedValue(null);

      await expect(service.file('ws-1', '2026-01-01', '2026-03-31')).rejects.toThrow(
        BadRequestException,
      );
      expect(returnRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('refuses to file a period twice', async () => {
      returnRepo.findOne.mockResolvedValue({ status: TaxReturnStatus.FILED });

      await expect(service.file('ws-1', '2026-01-01', '2026-03-31')).rejects.toThrow(
        ConflictException,
      );
    });

    it('writes the snapshot and stamps the filing time', async () => {
      transactionRepo.find.mockResolvedValue([tx({ id: 'a', taxAmount: '10.00' })]);

      const filed = await service.file('ws-1', '2026-01-01', '2026-03-31');

      expect(filed.status).toBe(TaxReturnStatus.FILED);
      expect(filed.filedAt).toBeInstanceOf(Date);
      expect(filed.snapshot).toHaveLength(1);
      expect(filed.snapshot?.[0].transactionId).toBe('a');
    });

    it('takes the filing time from the database clock, which stamps confirmations (#669)', async () => {
      transactionRepo.find.mockResolvedValue([tx({ id: 'a', taxAmount: '10.00' })]);

      const filed = await service.file('ws-1', '2026-01-01', '2026-03-31');

      // The app clock may differ: a row confirmed just after would look earlier.
      expect(filed.filedAt).toEqual(databaseNow);
    });

    it('locks exactly the transactions it reported', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ id: 'a', taxAmount: '10.00' }),
        tx({ id: 'b', taxAmount: '20.00' }),
        tx({ id: 'c', taxAmount: '0.00' }),
      ]);

      await service.file('ws-1', '2026-01-01', '2026-03-31');

      const builder = manager.createQueryBuilder.mock.results[0].value;
      expect(builder.set).toHaveBeenCalledWith({ taxLocked: true });
      // The zero-tax row contributed nothing, so locking it would freeze a row
      // the return never mentioned.
      expect(builder.whereInIds).toHaveBeenCalledWith(['a', 'b']);
    });

    it('locks nothing when the period is empty', async () => {
      transactionRepo.find.mockResolvedValue([]);

      await service.file('ws-1', '2026-01-01', '2026-03-31');

      expect(manager.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('saves the return and locks inside one database transaction', async () => {
      transactionRepo.find.mockResolvedValue([tx({ id: 'a', taxAmount: '10.00' })]);

      await service.file('ws-1', '2026-01-01', '2026-03-31');

      // A crash between the two would leave a return claiming to be filed over
      // transactions that are still editable.
      expect(returnRepo.manager.transaction).toHaveBeenCalledTimes(1);
    });

    it('audits the filing against the persisted return row', async () => {
      // The period's draft; then no filed return overlapping it.
      returnRepo.findOne.mockResolvedValueOnce({ id: 'ret-1', status: TaxReturnStatus.DRAFT });

      await service.file('ws-1', '2026-01-01', '2026-03-31', 'user-1');

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws-1',
          actorId: 'user-1',
          entityType: EntityType.TAX_RETURN,
          entityId: 'ret-1',
          action: AuditAction.UPDATE,
          diff: {
            before: expect.objectContaining({ status: TaxReturnStatus.DRAFT }),
            after: expect.objectContaining({ status: TaxReturnStatus.FILED }),
          },
          meta: {
            periodStart: '2026-01-01',
            periodEnd: '2026-03-31',
            status: TaxReturnStatus.FILED,
          },
        }),
      );
      expect(auditService.createEvent.mock.calls[0][0].severity).toBeUndefined();
    });

    it('still files when the audit log fails', async () => {
      auditService.createEvent.mockRejectedValue(new Error('audit down'));

      await expect(service.file('ws-1', '2026-01-01', '2026-03-31', 'user-1')).resolves.toMatchObject(
        { status: TaxReturnStatus.FILED },
      );
    });
  });

  describe('reopen', () => {
    const manager = {
      save: vi.fn(async (_entity: unknown, row: unknown) => (stored = row)),
      createQueryBuilder: vi.fn(),
      // The filing lock, and the returns read under it.
      query: vi.fn(async () => []),
      getRepository: () => returnRepo,
    };

    beforeEach(() => {
      const update = {
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        whereInIds: vi.fn().mockReturnThis(),
        execute: vi.fn().mockResolvedValue({ affected: 1 }),
      };
      manager.createQueryBuilder.mockReturnValue(update);
      returnRepo.manager = {
        transaction: vi.fn(async (cb: (m: unknown) => unknown) => cb(manager)),
      } as never;
    });

    it('refuses when the period is not filed', async () => {
      returnRepo.findOne.mockResolvedValue({ status: TaxReturnStatus.DRAFT });

      await expect(service.reopen('ws-1', '2026-01-01', '2026-03-31')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('keeps locked the rows another filed return holds', async () => {
      returnRepo.findOne.mockResolvedValue({
        id: 'ret-1',
        workspaceId: 'ws-1',
        status: TaxReturnStatus.FILED,
        snapshot: [{ transactionId: 'a' }, { transactionId: 'b' }],
      });
      returnRepo.find.mockResolvedValue([{ id: 'ret-year', snapshot: [{ transactionId: 'b' }] }]);

      await service.reopen('ws-1', '2026-01-01', '2026-03-31');

      const builder = manager.createQueryBuilder.mock.results.at(-1)?.value;
      expect(builder.whereInIds).toHaveBeenCalledWith(['a']);
    });

    it('unlocks the transactions and clears the submission record', async () => {
      returnRepo.findOne.mockResolvedValue({
        id: 'ret-1',
        status: TaxReturnStatus.FILED,
        snapshot: [{ transactionId: 'a' }, { transactionId: 'b' }],
      });

      const reopened = await service.reopen('ws-1', '2026-01-01', '2026-03-31');

      const builder = manager.createQueryBuilder.mock.results.at(-1)?.value;
      expect(builder.set).toHaveBeenCalledWith({ taxLocked: false });
      expect(builder.whereInIds).toHaveBeenCalledWith(['a', 'b']);
      expect(reopened).toMatchObject({
        status: TaxReturnStatus.DRAFT,
        filedAt: null,
        snapshot: null,
      });
    });

    it('audits the reopen as a warning', async () => {
      returnRepo.findOne.mockResolvedValue({
        id: 'ret-1',
        workspaceId: 'ws-1',
        periodStart: '2026-01-01',
        periodEnd: '2026-03-31',
        status: TaxReturnStatus.FILED,
        snapshot: [],
      });

      await service.reopen('ws-1', '2026-01-01', '2026-03-31', 'user-1');

      expect(auditService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws-1',
          entityType: EntityType.TAX_RETURN,
          entityId: 'ret-1',
          action: AuditAction.UPDATE,
          severity: Severity.WARN,
          meta: {
            periodStart: '2026-01-01',
            periodEnd: '2026-03-31',
            status: TaxReturnStatus.DRAFT,
          },
        }),
      );
    });

    it('still reopens when the audit log fails', async () => {
      returnRepo.findOne.mockResolvedValue({
        id: 'ret-1',
        status: TaxReturnStatus.FILED,
        snapshot: [],
      });
      auditService.createEvent.mockRejectedValue(new Error('audit down'));

      await expect(service.reopen('ws-1', '2026-01-01', '2026-03-31', 'user-1')).resolves.toMatchObject(
        { status: TaxReturnStatus.DRAFT },
      );
    });
  });

  describe('reverse charge', () => {
    it('reports the notional figure on both sides so the entries cancel', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({
          id: 'rc',
          taxAmount: '0.00',
          taxReverseCharge: true,
          taxNotionalAmount: '190.00',
        }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');

      expect(totals.outputTax).toBe(190);
      expect(totals.inputTax).toBe(190);
      // The whole point: it is declared, and it costs nothing.
      expect(totals.netPayable).toBe(0);
    });

    it('marks the line so the return shows why it appears twice', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ taxAmount: '0.00', taxReverseCharge: true, taxNotionalAmount: '190.00' }),
      ]);

      const [line] = (await service.computeTotals('ws-1', '2026-01-01', '2026-03-31')).lines;
      expect(line.direction).toBe('reverse_charge');
      expect(line.taxAmount).toBe(190);
    });

    it('does not drop a reverse-charge row for having zero tax charged', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ taxAmount: '0.00', taxReverseCharge: true, taxNotionalAmount: '190.00' }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');
      expect(totals.lines).toHaveLength(1);
    });

    it('still skips a reverse-charge row that has no notional figure', async () => {
      transactionRepo.find.mockResolvedValue([
        tx({ taxAmount: '0.00', taxReverseCharge: true, taxNotionalAmount: null }),
      ]);

      const totals = await service.computeTotals('ws-1', '2026-01-01', '2026-03-31');
      expect(totals.lines).toHaveLength(0);
    });
  });

  describe('a filed return does not move when the counting rules do', () => {
    it('shows the figures and lines it was filed with, whatever the rates and rows are now', async () => {
      const line = { transactionId: 'a', taxAmount: '10.00' };
      returnRepo.findOne.mockResolvedValue({
        id: 'ret-1',
        status: TaxReturnStatus.FILED,
        jurisdictionId: 'j-kz',
        currency: 'KZT',
        outputTax: '0.00',
        inputTax: '10.00',
        netPayable: '-10.00',
        snapshot: [line],
        filedAt: new Date('2026-04-02'),
      });
      // Today the rate is different and the row has changed: neither may reach a filed return.
      exchangeRates.getRateOrNull.mockResolvedValue(99);
      transactionRepo.find.mockResolvedValue([tx({ id: 'a', taxAmount: '77.00' })]);
      const jurisdictions = { findById: vi.fn().mockResolvedValue({ name: 'Kazakhstan', taxName: 'VAT' }) };
      const filedService = new TaxReturnsService(
        returnRepo,
        transactionRepo,
        adoption as never,
        exchangeRates as never,
        jurisdictions as never,
        auditService as never,
        { emit: vi.fn() } as never,
      );

      const document = await filedService.buildDocumentInput('ws-1', '2026-01-01', '2026-03-31');

      expect(document).toMatchObject({ status: 'filed', outputTax: 0, inputTax: 10, netPayable: -10 });
      expect(document.lines).toEqual([line]);
    });
  });
});

describe('TaxReturnsService filing day', () => {
  it("dates the filing on the workspace's clock, not UTC's", async () => {
    resetWorkspaceZoneCache();
    const record = {
      id: 'ret-1',
      status: TaxReturnStatus.FILED,
      jurisdictionId: 'j-kz',
      currency: 'KZT',
      outputTax: '0.00',
      inputTax: '0.00',
      netPayable: '0.00',
      snapshot: [],
      // 22:00 UTC on 1 April is already 2 April at UTC+14.
      filedAt: new Date('2026-04-01T22:00:00Z'),
    };
    const workspaces = {
      findOne: vi.fn(async () => ({ settings: { timeZone: 'Pacific/Kiritimati' } })),
    };
    const returnRepo = createRepoMock();
    returnRepo.findOne.mockResolvedValue(record);
    returnRepo.find.mockResolvedValue([]);
    Object.assign(returnRepo, { manager: { getRepository: () => workspaces } });
    const transactionRepo = createRepoMock();
    transactionRepo.find.mockResolvedValue([]);
    const service = new TaxReturnsService(
      returnRepo,
      transactionRepo,
      {} as never,
      {} as never,
      { findById: vi.fn(async () => ({ name: 'KZ', taxName: 'VAT' })) } as never,
      {} as never,
      {} as never,
    );

    const document = await service.buildDocumentInput('ws-1', '2026-01-01', '2026-03-31');

    expect(document.filedAt).toBe('2026-04-02');
  });
});
