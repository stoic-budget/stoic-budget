// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { formatInvoiceDate } from './invoices-format';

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
