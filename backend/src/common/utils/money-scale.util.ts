import type { ValueTransformer } from 'typeorm';

/**
 * Money columns an imported amount lands in keep four decimals, so a
 * three-decimal currency (KWD 12.345) is stored to the fils (#1139).
 * Postgres pads every value to four ("42.5000"); it is read back padded to
 * two, as before the columns widened ("42.50"), with a third or fourth
 * decimal only when the amount has one ("12.345").
 */
export const moneyScaleTransformer: ValueTransformer = {
  to: value => value,
  from: value => (typeof value === 'string' ? value.replace(/(\.\d{2}\d*?)0+$/, '$1') : value),
};

/**
 * The options every widened money column shares beside its `type: 'decimal'`,
 * which each column names itself (a `number | null` property needs it written).
 */
export const MONEY_SCALE = {
  precision: 17,
  scale: 4,
  transformer: moneyScaleTransformer,
} as const;

/**
 * Reads a widened column back the way it looked before it was widened: padded to
 * `minDecimals` and no further, with extra decimals only when the value has them.
 */
const padTransformer = (minDecimals: number): ValueTransformer => ({
  to: value => value,
  from: value =>
    typeof value === 'string'
      ? value.replace(new RegExp(`(\\.\\d{${minDecimals}}\\d*?)0+$`), '$1')
      : value,
});

/** A tax rate in percent: 7.55 and 8.255 are kept exactly; a stored 12.00 still reads "12.00". */
export const TAX_RATE_SCALE = {
  precision: 9,
  scale: 4,
  transformer: padTransformer(2),
} as const;

/** An exchange rate: 0.000012345 is kept exactly; a stored 1.08500000 still reads "1.08500000". */
export const EXCHANGE_RATE_SCALE = {
  precision: 22,
  scale: 12,
  transformer: padTransformer(8),
} as const;
