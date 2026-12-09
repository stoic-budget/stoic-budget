import { pricingDecimalsOf } from '../../contracts/money/pricing';

/**
 * How a document prints its money: the currency code and the decimals its lines were priced to.
 * Documents issued before whole-yen pricing (#1216) print two decimals in every currency, as
 * they always did; a newer yen document prints whole units, so the page shows the counted figure.
 */
export interface Printing {
  code: string;
  decimals: 0 | 2;
}

export const printingOf = (doc: { currency: string; pricingVersion: number }): Printing => ({
  code: doc.currency,
  decimals: pricingDecimalsOf(doc.currency, doc.pricingVersion),
});

/** An amount with its currency code, in the document's decimals. */
export const money = (amount: number | string, printing: Printing): string =>
  `${Number(amount).toFixed(printing.decimals)} ${printing.code}`;

/** A bare amount in the document's decimals (the e-mail's total and what is still owed). */
export const plainAmount = (amount: number | string, decimals: 0 | 2): string =>
  Number(amount).toFixed(decimals);

/** A unit price keeps its fraction in a whole-unit document: 12.5 per piece is not "13". */
export const unitMoney = (amount: number | string, printing: Printing): string =>
  Number.isInteger(Number(amount))
    ? money(amount, printing)
    : money(amount, { ...printing, decimals: 2 });
