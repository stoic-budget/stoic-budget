import { describe, expect, it, vi } from 'vitest';
import { MetalsService } from '../../../../src/modules/investments/metals.service';

const sale = (overrides: Record<string, unknown> = {}) => ({
  id: 's1',
  metal: 'gold',
  lotName: 'ACME Bar',
  quantity: '1',
  fineOunces: '1',
  proceeds: '1000',
  proceedsCurrency: 'XTS',
  costBasis: '800',
  costCurrency: 'EUR',
  soldOn: '2026-03-01',
  acquiredOn: '2026-01-01',
  counterparty: null,
  ownerUserId: null,
  workspaceId: 'ws-1',
  ...overrides,
});

describe('a metal sale whose currency has no rate on the day sold', () => {
  const viewOf = async (convert: (amount: number, from: string) => number | null) => {
    const service = Object.create(MetalsService.prototype) as MetalsService;
    (service as never as { convertOrNull: unknown }).convertOrNull = vi.fn(
      async (amount: number, from: string) => convert(amount, from),
    );
    return (
      service as never as { saleView: (s: unknown, c: unknown) => Promise<Record<string, unknown>> }
    ).saleView(sale(), { currency: 'EUR' });
  };

  it('has unknown proceeds and no realized figure, never a loss of the whole cost', async () => {
    const view = await viewOf((amount, from) => (from === 'XTS' ? null : amount));
    expect(view.proceeds).toBeNull();
    expect(view.realized).toBeNull();
    expect(view.costBasis).toBe(800);
  });

  it('flags a cost entered in a currency with no rate, which is not the same as no cost', async () => {
    const view = await viewOf((amount, from) => (from === 'EUR' ? amount : null));
    expect(view.proceeds).toBeNull();
    const service = Object.create(MetalsService.prototype) as MetalsService;
    (service as never as { convertOrNull: unknown }).convertOrNull = vi.fn(
      async (amount: number, from: string) => (from === 'XTS' ? null : amount),
    );
    const saleView = (
      service as never as { saleView: (s: unknown, c: unknown) => Promise<Record<string, unknown>> }
    ).saleView.bind(service);
    const costUnrated = await saleView(sale({ proceedsCurrency: 'EUR', costCurrency: 'XTS' }), { currency: 'EUR' });
    expect(costUnrated).toMatchObject({ proceeds: 1000, costBasis: null, realized: null, costNoRate: true });
    const neverEntered = await saleView(sale({ proceedsCurrency: 'EUR', costBasis: null }), { currency: 'EUR' });
    expect(neverEntered.costNoRate).toBeUndefined();
  });

  it('keeps the figures when there is a rate', async () => {
    const view = await viewOf(amount => amount);
    expect(view.proceeds).toBe(1000);
    expect(view.realized).toBe(200);
  });
});

describe('metal totals with a sale that has no rate', () => {
  it('leave the realized result unknown instead of adding what is known', async () => {
    const { metalTotals } = await import('../../../../src/modules/investments/metal-totals');
    const discounts = { gold: 0, silver: 0, platinum: 0, palladium: 0 } as never;
    const known = { metal: 'gold', realized: 200, proceeds: 1000 };
    const unknown = { metal: 'gold', realized: null, proceeds: null };
    expect(metalTotals([], [known] as never, discounts).byMetal[0].realized).toBe(200);
    expect(metalTotals([], [known, unknown] as never, discounts).byMetal[0].realized).toBeNull();
  });
});

describe('investment returns over a metal sale with no rate', () => {
  it('blocks with a missing-rate flag, not a missing-cost one, and adds no withdrawal', async () => {
    const { metalsSource } = await import('../../../../src/modules/investments/returns-sources');
    const flags: Array<{ code: string }> = [];
    const source = metalsSource(
      {
        accountId: 'acc-1',
        value: 0,
        lots: [],
        sales: [
          {
            lotName: 'ACME Bar',
            proceeds: null,
            costBasis: 800,
            acquiredOn: '2026-01-01',
            soldOn: '2026-03-01',
          },
        ],
      } as never,
      '2026-12-08',
      flags as never,
    );
    expect(source?.blockers).toContain('missing_fx');
    expect(source?.blockers).not.toContain('metal_cost_missing');
    expect(source?.flows.some(flow => flow.kind === 'withdrawal')).toBe(false);
    expect(flags.map(flag => flag.code)).toEqual(['missing_fx']);
  });
});

describe('the metals summary with a sale with no rate', () => {
  it('has an unknown realized total, not the sum of the other sales', async () => {
    const { realizedOf } = await import('../../../../src/modules/investments/metal-totals');
    expect(realizedOf([{ realized: 200, proceeds: 1 }, { realized: 50, proceeds: 1 }])).toBe(250);
    expect(realizedOf([{ realized: 200, proceeds: 1 }, { realized: null, proceeds: null }])).toBeNull();
    // No cost basis only: left out of the result, as before; the proceeds are known.
    expect(realizedOf([{ realized: 200, proceeds: 1 }, { realized: null, proceeds: 5 }])).toBe(200);
    // A cost that was entered but has no rate is unknown, not left out.
    expect(
      realizedOf([{ realized: 200, proceeds: 1 }, { realized: null, proceeds: 5, costNoRate: true }]),
    ).toBeNull();
  });
});
