import { describe, expect, it } from 'vitest';
import { parseTaxPercent, taxRateLabel } from './tax-rate-label';

describe('taxRateLabel', () => {
  it('adds the percent a name does not carry', () => {
    expect(taxRateLabel({ name: 'VAT', rate: '25.50' })).toBe('VAT (25.5%)');
  });

  it('is not fooled by a longer figure', () => {
    expect(taxRateLabel({ name: 'Rate 112%', rate: 12 })).toBe('Rate 112% (12%)');
  });

  it.each([
    ['VAT 12,5%', '12.50'],
    ['TVA 20 %', 20],
    ['VAT 19.00%', 19],
  ])('reads the rate %s already carries', (name, rate) => {
    expect(taxRateLabel({ name, rate })).toBe(name);
  });

  it('does not say it twice', () => {
    expect(taxRateLabel({ name: 'Tax exempt (0%)', rate: 0 })).toBe('Tax exempt (0%)');
  });
});

describe('parseTaxPercent', () => {
  it('reads a decimal point or comma, and nothing for an empty or unreadable field', () => {
    expect(parseTaxPercent('5,5')).toBe(5.5);
    expect(parseTaxPercent(' 19.5 ')).toBe(19.5);
    expect(parseTaxPercent('0')).toBe(0);
    expect(parseTaxPercent('')).toBeNull();
    expect(parseTaxPercent('   ')).toBeNull();
    expect(parseTaxPercent('abc')).toBeNull();
  });
});
