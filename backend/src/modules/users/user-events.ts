/** Emitted (and awaited) when a person saves a different profile time zone, "Auto" included. */
export const USER_TIME_ZONE_CHANGED = 'user.time-zone-changed';

export interface UserTimeZoneChanged {
  userId: string;
}
