/** "25.5%", not "26%": a rate rounded for display reads as a different rate. */
export function formatTaxPercent(rate: number | string | null | undefined): string {
  return `${Number(rate || 0)}%`;
}

/** "VAT (19%)", and "Tax exempt (0%)" as it is: a name may already carry its rate. */
export function taxRateLabel(taxRate: { name: string; rate: number | string }): string {
  const percent = formatTaxPercent(taxRate.rate);
  // Not as part of a longer figure: "VAT 112%" does not say 12%.
  const carried = new RegExp(`(?<![\\d.,])${percent.replace('.', '\\.')}`);
  return carried.test(taxRate.name) ? taxRate.name : `${taxRate.name} (${percent})`;
}
