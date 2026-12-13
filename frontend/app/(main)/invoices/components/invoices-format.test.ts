// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { formatInvoiceDate, taxRateLabel } from './invoices-format';

describe('formatInvoiceDate', () => {
  afterEach(() => window.localStorage.clear());

  it('follows the date order chosen in settings', () => {
    window.localStorage.setItem('user', JSON.stringify({ locale: 'en', dateFormat: 'dmy' }));
    expect(formatInvoiceDate('2026-12-13', 'en-US')).toBe('13.12.2026');
  });

  it("keeps the language's own short date on auto", () => {
    window.localStorage.setItem('user', JSON.stringify({ locale: 'en', dateFormat: 'auto' }));
    expect(formatInvoiceDate('2026-12-13', 'en-US')).toBe('Dec 13, 2026');
  });
});

describe('taxRateLabel', () => {
  it('adds the rate only when the name does not already say it', () => {
    expect(taxRateLabel({ name: 'Reduced', rate: 7 })).toBe('Reduced (7%)');
    expect(taxRateLabel({ name: 'USt 19%', rate: 19 })).toBe('USt 19%');
    expect(taxRateLabel({ name: 'Tax exempt (0%)', rate: 0 })).toBe('Tax exempt (0%)');
    expect(taxRateLabel({ name: 'MwSt 7,7 %', rate: 7.7 })).toBe('MwSt 7,7 %');
    // "10%" is not 0%: the name names another rate.
    expect(taxRateLabel({ name: 'Formerly 10%', rate: 0 })).toBe('Formerly 10% (0%)');
    expect(taxRateLabel({ name: 'KDV %18', rate: 18 })).toBe('KDV %18');
    expect(taxRateLabel({ name: 'MwSt 7.70%', rate: 7.7 })).toBe('MwSt 7.70%');
    expect(taxRateLabel({ name: 'USt 19.00 %', rate: 19 })).toBe('USt 19.00 %');
    expect(taxRateLabel({ name: 'VAT 17%', rate: 7 })).toBe('VAT 17% (7%)');
    expect(taxRateLabel({ name: 'VAT 7.5%', rate: 7 })).toBe('VAT 7.5% (7%)');
    expect(taxRateLabel({ name: 'KDV %7.5', rate: 7 })).toBe('KDV %7.5 (7%)');
  });
});
