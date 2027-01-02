import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatInvoiceDate } from '@/app/(main)/invoices/components/invoices-format';
import { formatDay } from '@/app/(main)/accounts/components/account-detail-styles';
import { statementMonth } from '@/app/(main)/statements/components/statements-list-item-parts';
import { formatDate, formatDateWithOptions, toDate } from './user-format';

describe('calendar days west of Greenwich', () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    // Node rereads TZ when it changes: New York is five hours behind UTC in March.
    process.env.TZ = 'America/New_York';
  });
  afterAll(() => {
    process.env.TZ = zone;
  });

  it('shows a transaction dated 1 March as 1 March, not 28 February', () => {
    expect(formatDate('2026-03-01', { dateFormat: 'dmy' })).toBe('01.03.2026');
    // The same day as a `date` column serializes it.
    expect(formatDate('2026-03-01T00:00:00.000Z', { dateFormat: 'dmy' })).toBe('01.03.2026');
  });

  it('shows an invoice due on 1 March on 1 March', () => {
    expect(formatInvoiceDate('2026-03-01', 'en-US')).toBe('Mar 1, 2026');
  });

  it("links a statement ending on 1 December to December's report (#1598)", () => {
    const statement = { source: 'upload', statementDateFrom: '2026-11-02', statementDateTo: '2026-12-01' };
    expect(statementMonth(statement as never)).toBe('2026-12');
  });

  it('still shows a real instant in local time', () => {
    expect(formatDate('2026-03-01T03:00:00.000Z', { dateFormat: 'dmy' })).toBe('28.02.2026');
  });

  it('shows account and loan days as that day too', () => {
    expect(formatDay('2026-03-01', 'en-US')).toBe('Mar 1, 2026');
  });

  it('reads an impossible day as no day, not one rolled into the next month', () => {
    expect(toDate('2026-13-01')).toBeNull();
    expect(toDate('2026-02-30')).toBeNull();
  });
});

describe('formatDateWithOptions on another clock', () => {
  it('takes the day and the time from the zone asked for, and names it, in a chosen date order', () => {
    // 20:30 UTC on Dec 1 is already Dec 2 in Tokyo.
    const label = formatDateWithOptions(
      '2026-12-01T20:30:00.000Z',
      { locale: 'en', dateFormat: 'dmy' },
      {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Tokyo',
        timeZoneName: 'short',
      },
    );
    expect(label).toBe('02.12.2026, 05:30 GMT+9');
  });
});
