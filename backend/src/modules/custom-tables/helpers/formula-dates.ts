/**
 * A day typed in a formula cell, in the two shapes filters and sorting read
 * (row-query): ISO, and DD.MM.YYYY day first (one-digit day or month and a
 * time after it allowed). Another dotted date is refused rather than read
 * month first by the JavaScript reader, which takes anything else. A day or
 * month out of range (31.02, 05.13) would roll over in Date.UTC, so it is
 * refused, as Postgres to_date refuses it.
 */
export function readDayText(text: string): Date | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(text);
  const [y, m, d] = (iso ? iso.slice(1) : dmy ? [dmy[3], dmy[2], dmy[1]] : []).map(Number);
  if (!y) {
    if (/^\d{1,2}\.\d{1,2}\./.test(text)) {
      return null;
    }
    const loose = new Date(text);
    return Number.isNaN(loose.getTime()) ? null : loose;
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}
