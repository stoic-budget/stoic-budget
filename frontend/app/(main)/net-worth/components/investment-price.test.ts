import { describe, expect, it } from 'vitest';
import { isStaleQuote, isUnpriced } from './investment-price';

describe('isStaleQuote', () => {
  const now = new Date('2026-10-10T00:00:00Z');

  it('flags an automatic quote that stopped moving', () => {
    expect(isStaleQuote({ priceSource: 'auto', pricedAt: '2026-10-06T00:00:00Z' }, now)).toBe(true);
  });

  it('leaves a recent quote alone', () => {
    expect(isStaleQuote({ priceSource: 'auto', pricedAt: '2026-10-08T00:00:00Z' }, now)).toBe(false);
  });

  it('never flags a price typed by hand, which says so itself', () => {
    expect(isStaleQuote({ priceSource: 'manual', pricedAt: '2026-01-01T00:00:00Z' }, now)).toBe(false);
  });
});

describe('isUnpriced', () => {
  it('flags a ticker the source has never priced', () => {
    expect(isUnpriced({ symbol: 'ACME', pricedAt: null, price: 0 })).toBe(true);
  });

  it('leaves a priced ticker and a holding without a ticker alone', () => {
    expect(isUnpriced({ symbol: 'ACME', pricedAt: '2026-10-08T00:00:00Z', price: 7 })).toBe(false);
    expect(isUnpriced({ symbol: null, pricedAt: null, price: 0 })).toBe(false);
  });

  it('leaves alone a holding that carries its own price, such as imported cash (#696 review)', () => {
    expect(isUnpriced({ symbol: 'USD', pricedAt: null, price: 1 })).toBe(false);
  });
});
