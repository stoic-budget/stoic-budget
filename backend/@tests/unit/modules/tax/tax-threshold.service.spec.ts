import type { Mock } from 'vitest';
import { IsNull, Not } from 'typeorm';
import { createRepoMock } from '../../../helpers/create-repo-mock';
import { TaxThresholdPeriod } from '@/entities/tax-jurisdiction.entity';
import { TransactionType } from '@/entities/transaction.entity';
import { VatStatus } from '@/entities/workspace.entity';
import { EffectRuntime } from '@/common/effect/effect-runtime';
import { ExchangeRatesService } from '@/modules/exchange-rates/exchange-rates.service';
import { TaxThresholdService } from '@/modules/tax/tax-threshold.service';

describe('TaxThresholdService', () => {
  let service: TaxThresholdService;
  let workspaceRepo: ReturnType<typeof createRepoMock>;
  let transactionRepo: ReturnType<typeof createRepoMock>;
  let adoption: { getCurrentJurisdiction: Mock };
  let exchangeRates: { getRateOrNull: Mock };
  let events: { emit: Mock };
  let workspace: Record<string, unknown>;

  const GB = {
    id: 'j-gb',
    code: 'GB',
    currency: 'GBP',
    registrationThreshold: '90000.00',
    thresholdPeriod: TaxThresholdPeriod.ROLLING_12M,
  };

  const DE = {
    id: 'j-de',
    code: 'DE',
    currency: 'EUR',
    registrationThreshold: '25000.00',
    thresholdPeriod: TaxThresholdPeriod.CALENDAR_YEAR,
  };

  const sale = (net: string, over: Record<string, unknown> = {}) => ({
    id: 'tx-1',
    transactionDate: new Date('2026-05-01'),
    currency: 'GBP',
    transactionType: TransactionType.INCOME,
    taxNetAmount: net,
    ...over,
  });

  const NOW = new Date('2026-06-15T00:00:00.000Z');

  beforeEach(() => {
    vi.clearAllMocks();
    workspace = {
      id: 'ws-1',
      vatStatus: VatStatus.SMALL_BUSINESS,
      settings: null,
      taxThresholdAlertLevel: 0,
      taxThresholdAlertWindow: null,
    };
    workspaceRepo = createRepoMock();
    workspaceRepo.findOne.mockImplementation(async () => workspace);
    workspaceRepo.save.mockImplementation(async (row: unknown) => row);
    // The re-arm writes the two alert columns: the stored workspace follows.
    workspaceRepo.update.mockImplementation(async (_where: unknown, patch: object) => {
      Object.assign(workspace, patch);
      return { affected: 1 };
    });
    transactionRepo = createRepoMock();
    transactionRepo.find.mockResolvedValue([]);
    adoption = { getCurrentJurisdiction: vi.fn().mockResolvedValue(GB) };
    exchangeRates = { getRateOrNull: vi.fn().mockResolvedValue(1) };
    events = { emit: vi.fn() };

    service = new TaxThresholdService(
      workspaceRepo,
      transactionRepo,
      adoption as never,
      exchangeRates as never,
      events as never,
    );
  });

  describe('a sale dated before the first stored rate (#787)', () => {
    const effects = new EffectRuntime();
    afterAll(() => effects.onModuleDestroy());

    it('is left out and named, never counted at a rate quoted later', async () => {
      // Only rate on record: USD->EUR from 2026-11-20; the sale is 2026-01-10.
      const day = (value: unknown) => new Date(value as string).toISOString().slice(0, 10);
      const stored = { baseCurrency: 'USD', targetCurrency: 'EUR', rate: '0.5', rateDate: '2026-11-20' };
      const matches = (where: Record<string, any>) =>
        Object.entries(where).every(([key, expected]) => {
          if (key !== 'rateDate') return (stored as Record<string, unknown>)[key] === expected;
          if (expected?.type === 'lessThanOrEqual') return day(stored.rateDate) <= day(expected.value);
          if (expected?.type === 'moreThan') return day(stored.rateDate) > day(expected.value);
          return day(stored.rateDate) === day(expected);
        });
      const rateRepo = { find: vi.fn(async () => []), findOne: vi.fn(async ({ where }: any) => (matches(where) ? stored : null)) };
      global.fetch = vi.fn(async () => new Response(null, { status: 404 })) as never;
      const rates = new ExchangeRatesService(
        rateRepo as never,
        { get: vi.fn(async () => undefined), set: vi.fn() } as never,
        { get: vi.fn(() => undefined) } as never,
        effects,
      );
      adoption.getCurrentJurisdiction.mockResolvedValue(DE);
      transactionRepo.find.mockResolvedValue([
        sale('10000.00', { currency: 'USD', transactionDate: new Date('2026-01-10') }),
      ]);
      const real = new TaxThresholdService(workspaceRepo, transactionRepo, adoption as never, rates, events as never);

      const status = await real.getStatus('ws-1', new Date('2026-12-01T00:00:00.000Z'));

      expect(status).toMatchObject({
        turnover: null,
        percentUsed: null,
        missingRateCurrencies: ['USD'],
      });
    });
  });

  describe('an invoice payment still waiting for its VAT', () => {
    it('is not counted gross: turnover is unknown and the invoice currency named', async () => {
      transactionRepo.find.mockResolvedValue([
        sale('0', { taxNetAmount: null, taxAmount: null, taxSource: 'parsed', amount: '500' }),
      ]);
      Object.assign(transactionRepo, {
        manager: { query: vi.fn(async () => [{ currency: 'USD' }]), exists: vi.fn(async () => false) },
      });

      expect(await service.getStatus('ws-1', NOW)).toMatchObject({
        turnover: null,
        missingRateCurrencies: ['USD'],
      });
    });
  });

  describe('getStatus', () => {
    it('is absent when the workspace has no jurisdiction', async () => {
      adoption.getCurrentJurisdiction.mockResolvedValue(null);
      expect(await service.getStatus('ws-1', NOW)).toBeNull();
    });

    it('measures turnover over counted (confirmed, not duplicate, not transfer, not trashed) sales only', async () => {
      await service.getStatus('ws-1', NOW);

      // Both alternatives (no statement / statement not trashed) count confirmed,
      // non-duplicate, non-transfer rows of this workspace only.
      const where = transactionRepo.find.mock.calls[0][0].where;
      expect(where).toHaveLength(2);
      for (const branch of where) {
        expect(branch).toMatchObject({ isVerified: true, isDuplicate: false, workspaceId: 'ws-1' });
        expect(branch.transferPairId).toEqual(IsNull());
        // Every sale, assessed or not: a row in an income category that is not
        // wages, interest or the Uncategorized fallback (checked in SQL by the e2e).
        expect(branch.categoryId.type).toBe('raw');
      }
      expect(where[0].statementId).toEqual(IsNull());
      expect(where[1].statement).toEqual({ deletedAt: IsNull() });
    });

    it('sums the net of sales, not the tax on them', async () => {
      transactionRepo.find.mockResolvedValue([sale('10000.00'), sale('5000.00')]);

      const status = await service.getStatus('ws-1', NOW);

      expect(status?.turnover).toBe(15000);
      expect(status?.percentUsed).toBeCloseTo(16.67, 1);
    });

    it('converts foreign sales at the rate for their own date', async () => {
      transactionRepo.find.mockResolvedValue([sale('1000.00', { currency: 'USD' })]);
      exchangeRates.getRateOrNull.mockResolvedValue(0.8);

      const status = await service.getStatus('ws-1', NOW);

      expect(exchangeRates.getRateOrNull).toHaveBeenCalledWith(
        'USD',
        'GBP',
        new Date('2026-05-01'),
        'ws-1',
      );
      expect(status?.turnover).toBe(800);
    });

    it('counts a sale with no VAT worked out at its full amount', async () => {
      // Below the threshold no VAT is assessed, so there is no net figure yet.
      transactionRepo.find.mockResolvedValue([sale(null as never, { amount: '4000.00' })]);

      const status = await service.getStatus('ws-1', NOW);

      expect(status?.turnover).toBe(4000);
    });

    it('leaves wages, loans, transfers and tax refunds out of turnover', async () => {
      transactionRepo.find.mockResolvedValue([
        sale('1000.00'),
        sale('2000.00', { transactionNature: 'salary' }),
        sale('3000.00', { transactionNature: 'loan' }),
        sale('4000.00', { transactionNature: 'tax' }),
      ]);

      expect((await service.getStatus('ws-1', NOW))?.turnover).toBe(1000);
    });

    it('leaves out a sale with no exchange rate for its day, and says which currency', async () => {
      transactionRepo.find.mockResolvedValue([
        sale('1000.00'),
        sale('500.00', { currency: 'USD' }),
      ]);
      exchangeRates.getRateOrNull.mockResolvedValue(null);

      const status = await service.getStatus('ws-1', NOW);

      // Taking 1 for the missing rate would count $500 as £500; the partial
      // sum is no figure either.
      expect(status?.turnover).toBeNull();
      expect(status?.percentUsed).toBeNull();
      expect(status?.missingRateCurrencies).toEqual(['USD']);
      expect(status?.missing).toEqual([{ currency: 'USD', firstDay: '2026-05-01' }]);
    });

    it('is absent for a VAT-registered workspace, which is past the threshold', async () => {
      workspace.vatStatus = VatStatus.REGISTERED;
      transactionRepo.find.mockResolvedValue([sale('100000.00')]);

      expect(await service.getStatus('ws-1', NOW)).toBeNull();
    });

    it('is absent for household money', async () => {
      workspace.settings = { profile: 'home' };

      expect(await service.getStatus('ws-1', NOW)).toBeNull();
    });

    it('reports no percentage when the jurisdiction publishes no threshold', async () => {
      adoption.getCurrentJurisdiction.mockResolvedValue({
        ...GB,
        registrationThreshold: null,
        thresholdPeriod: null,
      });
      transactionRepo.find.mockResolvedValue([sale('10000.00')]);

      const status = await service.getStatus('ws-1', NOW);

      expect(status?.threshold).toBeNull();
      expect(status?.percentUsed).toBe(0);
    });

    it('measures a calendar-year threshold over that year', async () => {
      adoption.getCurrentJurisdiction.mockResolvedValue(DE);

      const status = await service.getStatus('ws-1', NOW);

      expect(status?.periodStart).toBe('2026-01-01');
      expect(status?.periodEnd).toBe('2026-12-31');
      expect(status?.window).toBe('2026');
    });

    it('measures a rolling threshold over the twelve months ending today', async () => {
      const status = await service.getStatus('ws-1', NOW);

      expect(status?.periodStart).toBe('2025-06-16');
      expect(status?.periodEnd).toBe('2026-06-15');
    });
  });

  describe('checkWorkspace', () => {
    const turnoverOf = (net: string) => transactionRepo.find.mockResolvedValue([sale(net)]);

    describe('with a sale that has no exchange rate', () => {
      const unpriced = () => {
        transactionRepo.find.mockResolvedValue([
          sale('1000.00'),
          sale('95000.00', { currency: 'USD' }),
        ]);
        exchangeRates.getRateOrNull.mockImplementation(async (from: string) =>
          from === 'USD' ? null : 1,
        );
      };

      it('raises no alert from the priced part', async () => {
        transactionRepo.find.mockResolvedValue([
          sale('80000.00'),
          sale('5000.00', { currency: 'USD' }),
        ]);
        exchangeRates.getRateOrNull.mockImplementation(async (from: string) =>
          from === 'USD' ? null : 1,
        );

        const status = await service.checkWorkspace('ws-1', NOW);

        expect(status?.turnover).toBeNull();
        expect(events.emit).not.toHaveBeenCalled();
        expect(workspaceRepo.save).not.toHaveBeenCalled();
      });

      it('keeps the last alert level instead of clearing or advancing it', async () => {
        workspace.taxThresholdAlertLevel = 80;
        workspace.taxThresholdAlertWindow = 'rolling:GB';
        unpriced();

        await service.checkWorkspace('ws-1', NOW);

        expect(workspaceRepo.update).not.toHaveBeenCalled();
        expect(workspaceRepo.save).not.toHaveBeenCalled();
        expect(events.emit).not.toHaveBeenCalled();
        expect(workspace.taxThresholdAlertLevel).toBe(80);
      });
    });

    it('says nothing below 80%', async () => {
      turnoverOf('50000.00');
      await service.checkWorkspace('ws-1', NOW);
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('warns once at 80%', async () => {
      turnoverOf('72000.00');

      await service.checkWorkspace('ws-1', NOW);

      expect(events.emit).toHaveBeenCalledTimes(1);
      expect(events.emit.mock.calls[0][0]).toBe('tax.threshold.reached');
      expect(events.emit.mock.calls[0][1]).toMatchObject({ level: 80 });
    });

    it('does not warn again on the next run', async () => {
      turnoverOf('72000.00');

      await service.checkWorkspace('ws-1', NOW);
      await service.checkWorkspace('ws-1', NOW);

      // The alert level and its window are stored, so a daily sweep is quiet
      // after the first crossing.
      expect(events.emit).toHaveBeenCalledTimes(1);
    });

    it('escalates from a warning to a breach', async () => {
      turnoverOf('72000.00');
      await service.checkWorkspace('ws-1', NOW);

      turnoverOf('95000.00');
      await service.checkWorkspace('ws-1', NOW);

      expect(events.emit).toHaveBeenCalledTimes(2);
      expect(events.emit.mock.calls[1][1]).toMatchObject({ level: 100 });
    });

    it('does not fall back to a warning once the breach was sent', async () => {
      turnoverOf('95000.00');
      await service.checkWorkspace('ws-1', NOW);

      turnoverOf('85000.00');
      await service.checkWorkspace('ws-1', NOW);

      expect(events.emit).toHaveBeenCalledTimes(1);
    });

    it('does not warn again the next days of a rolling window', async () => {
      turnoverOf('72000.00');

      await service.checkWorkspace('ws-1', new Date('2026-06-15T00:00:00.000Z'));
      await service.checkWorkspace('ws-1', new Date('2026-06-16T00:00:00.000Z'));
      await service.checkWorkspace('ws-1', new Date('2026-06-17T00:00:00.000Z'));

      expect(events.emit).toHaveBeenCalledTimes(1);
    });

    it('warns again when a rolling turnover fell clearly back below 80% and rises past it', async () => {
      turnoverOf('72000.00');
      await service.checkWorkspace('ws-1', new Date('2026-06-15T00:00:00.000Z'));
      turnoverOf('50000.00');
      await service.checkWorkspace('ws-1', new Date('2026-07-15T00:00:00.000Z'));
      expect(workspaceRepo.update).toHaveBeenCalledWith(
        { id: 'ws-1' },
        expect.objectContaining({ taxThresholdAlertLevel: 0 }),
      );
      turnoverOf('73000.00');
      await service.checkWorkspace('ws-1', new Date('2026-08-15T00:00:00.000Z'));

      expect(events.emit).toHaveBeenCalledTimes(2);
    });

    it('does not re-arm on a small dip around 80%', async () => {
      turnoverOf('72100.00');
      await service.checkWorkspace('ws-1', new Date('2026-06-15T00:00:00.000Z'));
      turnoverOf('71900.00');
      await service.checkWorkspace('ws-1', new Date('2026-06-16T00:00:00.000Z'));
      turnoverOf('72100.00');
      await service.checkWorkspace('ws-1', new Date('2026-06-17T00:00:00.000Z'));

      expect(events.emit).toHaveBeenCalledTimes(1);
    });

    it('re-arms in a new measuring window', async () => {
      adoption.getCurrentJurisdiction.mockResolvedValue(DE);
      transactionRepo.find.mockResolvedValue([sale('24000.00', { currency: 'EUR' })]);

      await service.checkWorkspace('ws-1', new Date('2026-06-15T00:00:00.000Z'));
      await service.checkWorkspace('ws-1', new Date('2027-06-15T00:00:00.000Z'));

      // A new year is a new threshold, so the alerts start again with no job
      // to clear the flags.
      expect(events.emit).toHaveBeenCalledTimes(2);
    });

    it('stays quiet when the jurisdiction publishes no threshold', async () => {
      adoption.getCurrentJurisdiction.mockResolvedValue({
        ...GB,
        registrationThreshold: null,
      });
      turnoverOf('999999.00');

      await service.checkWorkspace('ws-1', NOW);

      expect(events.emit).not.toHaveBeenCalled();
    });
  });

  describe('checkAll', () => {
    it('keeps sweeping after one workspace fails', async () => {
      workspaceRepo.find.mockResolvedValue([{ id: 'ws-1' }, { id: 'ws-2' }]);
      const failing = vi
        .spyOn(service, 'checkWorkspace')
        .mockRejectedValueOnce(new Error('rate lookup down'))
        .mockResolvedValueOnce(null);

      await service.checkAll();

      // One broken workspace must not deny every other workspace its alert.
      expect(failing).toHaveBeenCalledTimes(2);
    });
  });
});
