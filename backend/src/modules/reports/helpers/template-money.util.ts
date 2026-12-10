import { roundToScale } from '../../../common/utils/money.util';
import type { ReportCell } from '../report-document.util';

/** What a document prints for a figure a missing exchange rate leaves unknown. */
export const UNKNOWN_CELL = '—';

/** No rate, no figure: a sum short of an unconverted row is never printed as if it were whole. */
export const moneyCell = (value: number, unknown: boolean): ReportCell =>
  unknown ? UNKNOWN_CELL : roundToScale(value);

/** Whether any of these rows could not be converted: every figure adding them up is unknown. */
export const anyUnrated = (rows: ReadonlyArray<{ unrated?: boolean }>): boolean =>
  rows.some(row => row.unrated);
