import { expect } from 'vitest';

const RATES_HREF = '/settings/profile?tab=data&section=exchange-rates';

/** Every rate link on screen goes to the rates page (naming `day` if given) and is not nested. */
export function expectRateLink(day?: string): void {
  const links = [...document.querySelectorAll(`a[href^="${RATES_HREF}"]`)];
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    expect(link.getAttribute('href')).toBe(day ? `${RATES_HREF}&day=${day}` : RATES_HREF);
    expect(link.parentElement?.closest('a, button')).toBeNull();
  }
}
