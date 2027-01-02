export type HoldingKind = 'crypto' | 'brokerage' | 'metals' | 'property';

export interface HoldingPart {
  key: HoldingKind;
  /** Null while part of it has no exchange rate: unknown, never zero. */
  value: number | null;
}

/** The sum, or null as soon as one of the amounts is unknown. */
export const sumKnown = (values: ReadonlyArray<number | null>): number | null =>
  values.reduce<number | null>(
    (total, value) => (total === null || value === null ? null : total + value),
    0,
  );
