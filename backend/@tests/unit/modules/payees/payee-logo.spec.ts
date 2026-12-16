import { describe, expect, it } from 'vitest';
import { payeeLogoOf, websiteDomain } from '../../../../src/modules/payees/payee-logo';

describe('websiteDomain', () => {
  it.each([
    ['example.org', 'example.org'],
    ['  Example.ORG ', 'example.org'],
    ['www.example.org', 'example.org'],
    ['https://www.example.org/about?lang=en#team', 'example.org'],
    ['HTTP://shop.example.co.il:8080', 'shop.example.co.il'],
    ['пример.example', 'xn--e1afmkfd.example'],
  ])('reads %j as %j', (typed, domain) => {
    expect(websiteDomain(typed)).toBe(domain);
  });

  it.each(['', 'Example', 'not a site', '127.0.0.1', 'http://[::1]/', 'ftp://example.org', 'javascript:alert(1)'])(
    'takes %j for no website',
    typed => {
      expect(websiteDomain(typed)).toBeNull();
    },
  );
});

describe('payeeLogoOf', () => {
  it('names the picture by its path under /uploads', () => {
    expect(payeeLogoOf({ logoFile: 'a.webp', website: 'example.org' })).toEqual({
      logoUrl: '/uploads/payee-logos/a.webp',
      website: 'example.org',
    });
    expect(payeeLogoOf({ logoFile: null, website: null })).toEqual({ logoUrl: null, website: null });
  });
});
