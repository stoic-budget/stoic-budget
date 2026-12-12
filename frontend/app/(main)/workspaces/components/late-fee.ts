/** The late fee as typed: "1,5", "1.5 %" and "2%" all read as meant. */
export const readLateFee = (typed: string): number =>
  Number(typed.replace(/[\s%]/g, '').replace(',', '.')) || 0; // not money: a percentage
