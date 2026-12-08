import {
  dayInZone,
  loadCurrency,
  resetWorkspaceZoneCache,
  loadWorkspaceTimeZone,
  mergeWorkspaceTimeZone,
  resolveTimeZone,
  todayInZone,
  workspaceTimeZone,
  zonedTime,
} from '@/common/utils/workspace-time-zone.util';

describe('workspace time zone', () => {
  it('cuts the day by the zone, east of Greenwich', () => {
    const instant = new Date('2026-03-29T23:30:00Z');
    expect(instant.toISOString().slice(0, 10)).toBe('2026-03-29');
    expect(dayInZone(instant, 'Europe/Berlin')).toBe('2026-03-30');
  });

  it('cuts the day by the zone, west of Greenwich', () => {
    const instant = new Date('2026-10-02T02:00:00Z');
    expect(instant.toISOString().slice(0, 10)).toBe('2026-10-02');
    expect(dayInZone(instant, 'America/New_York')).toBe('2026-10-01');
  });

  it('follows the daylight-saving change on either side of it', () => {
    // Berlin skips 02:00 -> 03:00 on 2026-03-29: 00:30Z is 01:30, 01:00Z is already 03:00.
    expect(dayInZone(new Date('2026-03-29T00:30:00Z'), 'Europe/Berlin')).toBe('2026-03-29');
    expect(dayInZone(new Date('2026-03-28T22:59:00Z'), 'Europe/Berlin')).toBe('2026-03-28');
    expect(dayInZone(new Date('2026-03-28T23:00:00Z'), 'Europe/Berlin')).toBe('2026-03-29');
    expect(dayInZone(new Date('2026-10-24T22:30:00Z'), 'Europe/Berlin')).toBe('2026-10-25');
    expect(dayInZone(new Date('2026-10-25T23:30:00Z'), 'Europe/Berlin')).toBe('2026-10-26');
  });

  it('today takes the instant it is given', () => {
    expect(todayInZone('Asia/Tokyo', new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
  });

  it('falls back to UTC for no zone or a name that is not one', () => {
    expect(resolveTimeZone(null)).toBe('UTC');
    expect(resolveTimeZone('Mars/Olympus')).toBe('UTC');
    expect(resolveTimeZone('Europe/Berlin')).toBe('Europe/Berlin');
    expect(dayInZone(new Date('2026-03-29T23:30:00Z'), 'Mars/Olympus')).toBe('2026-03-29');
  });

  it('zonedTime lands on the wall clock', () => {
    expect(zonedTime(2026, 2, 30, 6, 'Europe/Berlin').toISOString()).toBe('2026-03-30T04:00:00.000Z');
  });

  it('prefers the workspace setting, then the owner, then UTC', () => {
    expect(workspaceTimeZone({ settings: { timeZone: 'Asia/Tokyo' } }, 'Europe/Berlin')).toBe('Asia/Tokyo');
    expect(workspaceTimeZone({ settings: {} }, 'Europe/Berlin')).toBe('Europe/Berlin');
    expect(workspaceTimeZone({ settings: { timeZone: 'nope' } }, null)).toBe('UTC');
    expect(workspaceTimeZone(null)).toBe('UTC');
  });

  it('merges the zone without touching other keys', () => {
    expect(mergeWorkspaceTimeZone({ profile: 'home' }, 'Asia/Tokyo')).toEqual({
      profile: 'home',
      timeZone: 'Asia/Tokyo',
    });
  });

  it('loads the zone of a workspace, the owner standing in when none is set', async () => {
    const own = { findOne: vi.fn(async () => ({ settings: { timeZone: 'Asia/Tokyo' }, owner: null })) };
    expect(await loadWorkspaceTimeZone(own, 'ws-1')).toBe('Asia/Tokyo');
    const owned = { findOne: vi.fn(async () => ({ settings: null, owner: { timeZone: 'Europe/Berlin' } })) };
    expect(await loadWorkspaceTimeZone(owned, 'ws-1')).toBe('Europe/Berlin');
    expect(await loadWorkspaceTimeZone({ findOne: vi.fn(async () => null) }, 'ws-1')).toBe('UTC');
  });
});

describe('loadCurrency', () => {
  it('asks once per workspace, forgets on reset, never caches a failed read', async () => {
    let calls = 0;
    let fail = true;
    const repository = {
      findOne: async () => {
        calls += 1;
        if (fail) throw new Error('database unavailable');
        return { currency: 'kzt' };
      },
    };

    expect(await loadCurrency(repository, 'ws-1')).toBeNull();
    await expect(loadCurrency(repository, 'ws-1', true)).rejects.toThrow('database unavailable');
    fail = false;
    expect(await loadCurrency(repository, 'ws-1')).toBe('KZT');
    expect(await loadCurrency(repository, 'ws-1')).toBe('KZT');
    expect(calls).toBe(3);

    // A write reads the database every time.
    expect(await loadCurrency(repository, 'ws-1', true)).toBe('KZT');
    expect(calls).toBe(4);

    resetWorkspaceZoneCache();
    expect(await loadCurrency(repository, 'ws-1')).toBe('KZT');
    expect(calls).toBe(5);
  });
});
