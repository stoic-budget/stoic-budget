import { describe, expect, it } from 'vitest';
import { currencyFromTimeZone } from './currency-from-time-zone';

describe('currencyFromTimeZone', () => {
  it.each([
    ['Europe/London', 'GBP'],
    ['Australia/Sydney', 'AUD'],
    ['America/Toronto', 'CAD'],
    ['America/New_York', 'USD'],
    ['Europe/Berlin', 'EUR'],
  ])('%s starts in %s', (zone, currency) => {
    expect(currencyFromTimeZone(zone)).toBe(currency);
  });

  it('has no answer for UTC, an unknown zone or nothing', () => {
    expect(currencyFromTimeZone('Etc/UTC')).toBeNull();
    expect(currencyFromTimeZone('Mars/Olympus')).toBeNull();
    expect(currencyFromTimeZone(null)).toBeNull();
  });
});
