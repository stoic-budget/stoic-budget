/** The code a currency's rates are kept under: upper-cased and trimmed, with NIS and ₪ read as ILS. */
export function rateCurrencyCode(currency: string): string {
  const normalized = currency.toUpperCase().trim();
  if (normalized === 'NIS' || normalized === '₪') {
    return 'ILS';
  }
  return normalized;
}
