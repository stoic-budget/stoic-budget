import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRANDS } from '../brands';
import { resolveVendorIcon } from '../index';

const slugOf = (name: string | null) => resolveVendorIcon(name)?.slug ?? null;

describe('resolveVendorIcon', () => {
  it.each([
    ['Netflix', 'netflix'],
    ['  NETFLIX ', 'netflix'],
    ['Netflix Premium Family', 'netflix'],
    ['Claude Pro', 'claude'],
    ['CLAUDE.AI SUBSCRIPTION', 'claude'],
    ['Linear', 'linear'],
    ['ZOOM.US 888-555-0100', 'zoom'],
    ['APPLE.COM/BILL', 'apple'],
    ['Apple Inc.', 'apple'],
    ['iCloud+', 'apple'],
    ['Deutsche Telekom AG', 'deutschetelekom'],
    ['www.spotify.com', 'spotify'],
  ])('finds the service %j', (name, slug) => {
    expect(slugOf(name)).toBe(slug);
  });

  it.each([
    ['LIDL SAGT DANKE 12345', 'lidl'],
    ['POS PURCHASE VISA LIDL 0042', 'lidl'],
    ['REWE Markt', 'rewe'],
    ['MCDONALDS 1234', 'mcdonalds'],
    ["McDonald's", 'mcdonalds'],
    ['McDonald’s', 'mcdonalds'],
    ['H&M', 'handm'],
    ['Aldi Süd', 'aldisud'],
    ['ALDI SUED', 'aldisud'],
    ['ALDI NORD', 'aldinord'],
    ['TARGET 00012345', 'target'],
    ['Otto GmbH', 'otto'],
    ['Paramount+', 'paramountplus'],
    ['ALDI SAGT DANKE 123', 'aldisud'],
    ['Otto GmbH & Co KG', 'otto'],
    ['TARGET T-1234', 'target'],
    ['MCDONALD S 1234', 'mcdonalds'],
    ['VISA 4111 LIDL', 'lidl'],
    ['CARD *1234 LIDL', 'lidl'],
    ['KARTENZAHLUNG 12.03 LIDL', 'lidl'],
    ['GOOGLE PAY LIDL 0042', 'lidl'],
    ['PAYPAL *SPOTIFYAB', 'spotify'],
  ])('finds the shop in the statement wording %j', (name, slug) => {
    expect(slugOf(name)).toBe(slug);
  });

  it('prefers the more specific name', () => {
    expect(slugOf('Google Drive')).toBe('googledrive');
    expect(slugOf('Google Workspace')).toBe('google');
    expect(slugOf('UBER *EATS')).toBe('ubereats');
    expect(slugOf('UBER *TRIP')).toBe('uber');
  });

  it("reads the shop behind a payment service's star, not the service", () => {
    expect(slugOf('PAYPAL *SPOTIFY')).toBe('spotify');
    expect(slugOf('GOOGLE *YouTube Premium')).toBe('youtube');
    expect(slugOf('PAYPAL *MEMBER ONE')).toBeNull();
    expect(slugOf('STRIPE *ACME STORE')).toBeNull();
    expect(slugOf('PayPal')).toBe('paypal');
  });

  it.each([
    'Miroslav Example',
    'Miro Example',
    'Claude Martin',
    'Jean-Claude Example',
    'Otto Example',
    'Penny Example',
    'Nike Example',
    'Kofi Example',
    'Zara Example',
    'Aldi Example',
    'Hetzner Example',
    'Claude Max Example',
    'GOOGLE PAY MEMBER ONE',
  ])('gives the person %j no brand', name => {
    expect(slugOf(name)).toBeNull();
  });

  it.each([
    "Applebee's",
    'Pineapple Bar',
    'Apple Orchard',
    'Hasana Store',
    'Linear Plumbing',
    'Zoom Car Wash',
    'Notional Ltd',
    'Orange Tree Cafe',
    'Shell Beach Hotel',
    'Über GmbH',
    'Just Eat It',
    'Grab It',
    'Orange Mobile Car Wash',
    'Shell Station Road Cafe',
    'Apple One Dental',
    'Apple Music School',
    'Linear App Example',
    'Medium Rare Steakhouse',
    'Railway Station Kiosk',
    'Telekom Example',
    'Parking near IKEA',
    'Net-flix',
    'ACME Store - Wireless Buds',
  ])('gives the other business %j no brand', name => {
    expect(slugOf(name)).toBeNull();
  });

  it('returns null for an empty name', () => {
    expect(resolveVendorIcon('')).toBeNull();
    expect(resolveVendorIcon('***')).toBeNull();
    expect(resolveVendorIcon(null)).toBeNull();
  });
});

describe('the brand list', () => {
  it('has exactly one picture for every brand', () => {
    const files = readdirSync(join(process.cwd(), 'public/images/vendor-icons')).sort();
    expect(files).toEqual(BRANDS.map(brand => `${brand.slug}.svg`).sort());
  });

  it('finds each brand by every name it lists', () => {
    for (const brand of BRANDS) {
      for (const name of [...(brand.names ?? []), ...(brand.alone ?? [])]) {
        expect([name, slugOf(name)]).toEqual([name, brand.slug]);
      }
    }
  });
});
