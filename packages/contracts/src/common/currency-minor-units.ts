/**
 * The digits after the decimal point a currency's amounts carry, as ISO 4217
 * lists them: 2 for most, 3 for the dinars and rials (KWD 12.345), 0 for the
 * yen or the won. ISO's own table, not Intl's: CLDR writes IQD with 0.
 */
const NOT_TWO: Readonly<Record<string, number>> = {
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  CLF: 4,
  UYW: 4,
};

/** A currency's minor units; 2 for a code it does not know. */
export const minorUnitsOf = (currency: string | null | undefined): number =>
  NOT_TWO[
    String(currency ?? '')
      .trim()
      .toUpperCase()
  ] ?? 2;

/**
 * The decimals money is stored and counted in: the currency's minor units, but
 * never fewer than two. A three-decimal currency (KWD) keeps its fils; a
 * zero-decimal one (JPY) keeps counting in hundredths, exactly as before
 * (whole-unit rounding is a separate decision, #1216).
 */
export const amountScaleOf = (currency: string | null | undefined): number =>
  Math.max(2, minorUnitsOf(currency));
