import { describe, expect, it } from 'vitest';
import { taxRateLabel } from './tax-rate-label';

describe('taxRateLabel', () => {
  it('adds the percent a name does not carry', () => {
    expect(taxRateLabel({ name: 'VAT', rate: '25.50' })).toBe('VAT (25.5%)');
  });

  it('is not fooled by a longer figure', () => {
    expect(taxRateLabel({ name: 'Rate 112%', rate: 12 })).toBe('Rate 112% (12%)');
  });

  it('does not say it twice', () => {
    expect(taxRateLabel({ name: 'Tax exempt (0%)', rate: 0 })).toBe('Tax exempt (0%)');
  });
});
