import { formatStoredDateWithOptions, readStoredTimeZone } from '@/app/lib/user-format-store';

const DATE_TIME = {
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
} as const;

/**
 * When something went to the trash or leaves it for good: on the profile's
 * clock (the browser's when the profile says "Auto"), with that zone named.
 */
export function formatTrashTime(value: string | Date | null | undefined, locale: string): string {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return '—';
  }
  const timeZone = readStoredTimeZone() ?? undefined;
  return formatStoredDateWithOptions(date, { ...DATE_TIME, timeZone }, locale);
}
