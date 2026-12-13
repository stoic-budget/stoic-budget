/**
 * The zone report schedules are sent in, picked as the server picks it
 * (`report-schedules.service` `timeZoneOf`): the profile's zone, and UTC when it
 * is "Auto" (none stored) or not a zone this runtime knows (#1394).
 */
export function scheduleTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone?.trim()) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}
