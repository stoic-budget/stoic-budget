export function publicCurrencyApiUrls(from: string, rateDate: string, isToday: boolean): string[] {
  const datePath = isToday ? 'latest' : rateDate;
  const fromCode = from.toLowerCase();
  const endpoint = `v1/currencies/${fromCode}.json`;
  return [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${datePath}/${endpoint}`,
    `https://${datePath}.currency-api.pages.dev/${endpoint}`,
  ];
}

export function baseCurrencyOfPublicUrl(url: string): string | null {
  const match = url.match(/\/currencies\/([a-z]{3})\.json$/i);
  return match ? match[1].toLowerCase() : null;
}

/** The mirror serves each day from its own subdomain: when one does not answer, none will. */
export const publicRateSite = (host: string): string =>
  host.endsWith('.currency-api.pages.dev') ? 'currency-api.pages.dev' : host;
