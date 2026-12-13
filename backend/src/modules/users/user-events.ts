/** Emitted (and awaited) when a person's effective time zone changes ("Auto" is UTC). */
export const USER_TIME_ZONE_CHANGED = 'user.time-zone-changed';

export interface UserTimeZoneChanged {
  userId: string;
  /** The zone their schedules were set in until now, already resolved ("Auto" → UTC). */
  previousTimeZone: string;
}
