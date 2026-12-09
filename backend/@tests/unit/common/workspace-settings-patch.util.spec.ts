import { mergeSettingsPatch } from '@/common/utils/workspace-settings-patch.util';
import { workspaceTimeZone } from '@/common/utils/workspace-time-zone.util';

describe('mergeSettingsPatch time zone', () => {
  const current = { timeZone: 'Pacific/Kiritimati', monthStart: { kind: 'last_day' } };

  it('sets the zone and keeps the other keys', () => {
    expect(mergeSettingsPatch({ monthStart: { kind: 'last_day' } }, { timeZone: 'Europe/Berlin' })).toEqual({
      monthStart: { kind: 'last_day' },
      timeZone: 'Europe/Berlin',
    });
  });

  it('clears the zone sent as null, so the owner zone applies again', () => {
    const settings = mergeSettingsPatch(current, { timeZone: null });

    expect(settings).toEqual({ monthStart: { kind: 'last_day' } });
    expect(workspaceTimeZone({ settings }, 'America/New_York')).toBe('America/New_York');
  });

  it('leaves the zone alone when the update does not mention it', () => {
    expect(mergeSettingsPatch(current, {})).toEqual(current);
    expect(mergeSettingsPatch(null, { timeZone: null })).toBeNull();
  });
});
