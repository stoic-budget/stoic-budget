import { describe, expect, it } from 'vitest';
import {
  isRecapDue,
  isSendHour,
  periodDays,
  recapPeriod,
} from '../../../src/modules/monthly-recap/recap-schedule';

describe('isSendHour', () => {
  it('opens at 9:00 in the person’s own zone', () => {
    const now = new Date('2026-12-01T08:30:00Z');
    expect(isSendHour('Europe/Berlin', now)).toBe(true);
    expect(isSendHour('America/New_York', now)).toBe(false);
    expect(isSendHour(null, now)).toBe(false);
    expect(isSendHour(null, new Date('2026-12-01T09:00:00Z'))).toBe(true);
  });
});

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

  it('waits for the workspace month to end when it starts on another day (#1891)', () => {
    const tenth = { monthStart: { kind: 'day' as const, day: 10 } };
    // "November" is 10 Nov – 9 Dec: on 1 Dec it still runs, on 10 Dec it has ended.
    expect(recapPeriod('UTC', new Date('2026-12-01T10:00:00Z'), tenth)).toBeNull();
    expect(recapPeriod('UTC', new Date('2026-12-10T10:00:00Z'), tenth)).toBe('2026-11');
    expect(recapPeriod('UTC', new Date('2026-12-16T23:00:00Z'), tenth)).toBe('2026-11');
    expect(recapPeriod('UTC', new Date('2026-12-17T10:00:00Z'), tenth)).toBeNull();
    // "November" of a month starting on the 25th is 25 Oct – 24 Nov.
    const payday = { monthStart: { kind: 'day' as const, day: 25 } };
    expect(recapPeriod('UTC', new Date('2026-11-25T10:00:00Z'), payday)).toBe('2026-11');
    expect(recapPeriod('UTC', new Date('2026-12-02T10:00:00Z'), payday)).toBeNull();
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

  it('gives the days of the workspace month it names (#1891)', () => {
    const tenth = { monthStart: { kind: 'day' as const, day: 10 } };
    expect(periodDays('2026-11', tenth)).toEqual({ start: '2026-11-10', end: '2026-12-09' });
    const payday = { monthStart: { kind: 'day' as const, day: 25 } };
    expect(periodDays('2026-11', payday)).toEqual({ start: '2026-10-25', end: '2026-11-24' });
  });
});
