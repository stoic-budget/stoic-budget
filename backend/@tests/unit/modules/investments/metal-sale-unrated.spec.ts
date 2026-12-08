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
    const known = { metal: 'gold', realized: 200 };
    const unknown = { metal: 'gold', realized: null };
    expect(metalTotals([], [known] as never, discounts).byMetal[0].realized).toBe(200);
    expect(metalTotals([], [known, unknown] as never, discounts).byMetal[0].realized).toBeNull();
  });
});
