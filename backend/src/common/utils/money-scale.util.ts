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
