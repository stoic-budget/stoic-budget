import { normalizeDate } from '../../../common/utils/number-normalizer.util';

/** Day, month and year with separators: a date's shape, whatever its order. */
const DATE_SHAPE = /\d{1,4}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4}/;

/**
 * A statement row's date. Text in a date's shape that is no real day, such as
 * an OCR misread "31/02/26", is a row lost, not a blank one: it goes on with
 * an invalid date, so the import counts it, keeps a sample to correct and
 * holds the statement for review (#636, #2172). Text in no date's shape is no
 * date.
 */
export function rowDate(text: string | null | undefined): Date | null {
  if (!text) return null;
  return normalizeDate(text) ?? (DATE_SHAPE.test(text) ? new Date(Number.NaN) : null);
}

/** Whether a row's date is a real one, not a lost row's stand-in. */
export const isRealDate = (date: Date | null | undefined): date is Date =>
  date instanceof Date && !Number.isNaN(date.getTime());
