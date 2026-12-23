/**
 * Quiet hours are stored as local hours, so they have to be compared against the
 * clock the user actually reads — not the server's.
 */
export const getLocalHour = (date: Date, timeZone?: string | null): number => {
  if (!timeZone) {
    return date.getHours();
  }

  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      hour12: false,
    }).format(date);
    const hour = Number.parseInt(formatted, 10);
    // Intl renders midnight as "24" in some ICU versions.
    return Number.isFinite(hour) ? hour % 24 : date.getHours();
  } catch {
    // Unknown time zone: fall back rather than silently muting notifications.
    return date.getHours();
  }
};

/**
 * When `hour` o'clock struck today on the user's clock, as an instant. Assumes the clock was not
 * changed since then; meaningful only once that hour has come.
 */
export const localHourStart = (date: Date, hour: number, timeZone?: string | null): Date => {
  const sinceMidnight = (h: number, m: number, s: number) => (h * 60 + m) * 60 + s;
  let elapsed = sinceMidnight(date.getHours(), date.getMinutes(), date.getSeconds());
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: false,
      }).formatToParts(date);
      const part = (type: string) => Number(parts.find(item => item.type === type)?.value ?? 0);
      elapsed = sinceMidnight(part('hour') % 24, part('minute'), part('second'));
    } catch {
      // Unknown time zone: the server's clock, as getLocalHour does.
    }
  }
  return new Date(date.getTime() - (elapsed - hour * 3600) * 1000 - date.getMilliseconds());
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The day of the week (0 = Sunday) on the clock the user reads, like getLocalHour. */
export const getLocalWeekday = (date: Date, timeZone?: string | null): number => {
  if (!timeZone) {
    return date.getDay();
  }

  try {
    const formatted = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date);
    const weekday = WEEKDAYS.indexOf(formatted);
    return weekday === -1 ? date.getDay() : weekday;
  } catch {
    return date.getDay();
  }
};

/**
 * True when `hour` falls inside the window. The window may wrap past midnight
 * (22 → 7), which is the common case, so a plain `start <= h < end` will not do.
 */
export const isWithinQuietHours = (
  hour: number,
  start: number | null | undefined,
  end: number | null | undefined,
): boolean => {
  if (start == null || end == null || start === end) {
    return false;
  }

  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
};

/** The first hour from `from` on (up to 23) that falls outside the quiet window. */
export const firstHourOutside = (
  from: number,
  start: number | null | undefined,
  end: number | null | undefined,
): number => {
  let hour = from;
  while (hour < 23 && isWithinQuietHours(hour, start, end)) {
    hour += 1;
  }
  return hour;
};
