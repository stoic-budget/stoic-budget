// A `date` column is written from a Date's local day, and the app builds dates at UTC midnight:
// on a machine west of UTC they would be stored a day early. So the process runs in UTC whatever
// the machine says. A workspace's own day comes from its time zone, never from this one.
// Import it first.
process.env.TZ = 'UTC';

// The database session too: `timestamp` columns have no zone, and `now()` fills them with the
// session's wall clock. A startup option outranks the database's and the role's own setting.
export const UTC_SESSION = { options: '-c timezone=UTC' };

/**
 * A connection URL with the UTC flag last in its own `options`: an `options` the URL carries
 * outranks the driver's, and the later `-c timezone` of two wins.
 */
export function withUtcSession(url: string): string {
  try {
    const parsed = new URL(url);
    const own = parsed.searchParams.get('options');
    parsed.searchParams.set('options', `${own ? `${own} ` : ''}${UTC_SESSION.options}`);
    return parsed.toString();
  } catch {
    return url;
  }
}
