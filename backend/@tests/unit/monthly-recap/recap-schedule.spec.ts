import { describe, expect, it } from 'vitest';
import {
  isRecapDue,
  periodDays,
  recapPeriod,
} from '../../../src/modules/monthly-recap/recap-schedule';

describe('recapPeriod', () => {
  it('names the month that ended, from 9:00 on the first day in the person’s own zone', () => {
    // 2026-12-01 08:30 UTC is still night in New York, already 09:30 in Berlin.
    const now = new Date('2026-12-01T08:30:00Z');
    expect(recapPeriod('Europe/Berlin', now)).toBe('2026-11');
    expect(recapPeriod('America/New_York', now)).toBeNull();
    expect(recapPeriod('Asia/Tokyo', now)).toBe('2026-11');
  });

  it('keeps offering it for the first week, then lets it go', () => {
    expect(recapPeriod('UTC', new Date('2026-12-07T23:00:00Z'))).toBe('2026-11');
    expect(recapPeriod('UTC', new Date('2026-12-08T10:00:00Z'))).toBeNull();
  });

  it('crosses the year, and falls back to UTC for a zone it does not know', () => {
    expect(recapPeriod('UTC', new Date('2027-01-02T10:00:00Z'))).toBe('2026-12');
    expect(recapPeriod('Mars/Olympus', new Date('2027-01-02T10:00:00Z'))).toBe('2026-12');
    expect(recapPeriod(null, new Date('2027-01-02T10:00:00Z'))).toBe('2026-12');
  });

  it('is not the time in the middle of a month', () => {
    expect(recapPeriod('UTC', new Date('2026-12-15T10:00:00Z'))).toBeNull();
  });
});

describe('isRecapDue', () => {
  it('is due once per workspace and month', () => {
    expect(isRecapDue({}, 'w1', '2026-11')).toBe(true);
    expect(isRecapDue({ w1: '2026-11' }, 'w1', '2026-11')).toBe(false);
    expect(isRecapDue({ w1: '2026-10' }, 'w1', '2026-11')).toBe(true);
    expect(isRecapDue({ w2: '2026-11' }, 'w1', '2026-11')).toBe(true);
    expect(isRecapDue(null, 'w1', '2026-11')).toBe(true);
  });
});

describe('periodDays', () => {
  it('gives the first and last day, leap years included', () => {
    expect(periodDays('2026-11')).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(periodDays('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
  });
});
