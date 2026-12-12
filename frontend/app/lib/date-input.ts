import { formatDay, localDay } from './contracts/money/day';

/** An ISO day, or an instant that says its zone: both name their day without the local clock. */
const ZONED = /^\d{4}-\d{2}-\d{2}($|T.*(Z|[+-]\d{2}:?\d{2})$)/;

/** The day a date input shows for a stored value, '' when it is no date. */
export const inputDay = (value: string | Date): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return typeof value !== 'string' || ZONED.test(value) ? formatDay(date) : localDay(date);
};
