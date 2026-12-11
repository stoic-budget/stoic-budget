/** "25.5%", not "26%": a rate rounded for display reads as a different rate. */
export function formatTaxPercent(rate: number | string | null | undefined): string {
  return `${Number(rate || 0)}%`;
}

/** "VAT (19%)", and "Tax exempt (0%)" as it is: a name may already carry its rate. */
export function taxRateLabel(taxRate: { name: string; rate: number | string }): string {
  const rate = Number(taxRate.rate || 0);
  // Written as people write it: "12,5 %", "19.00%".
  const carried = [...taxRate.name.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].some(
    ([, figure]) => Number(figure.replace(',', '.')) === rate, // not money: a tax rate in percent
  );
  return carried ? taxRate.name : `${taxRate.name} (${formatTaxPercent(rate)})`;
}
