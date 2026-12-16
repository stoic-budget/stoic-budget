import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VendorIcon } from './VendorIcon';

describe('VendorIcon', () => {
  it.each([
    ['ACME Store - Wireless Buds', 'A'],
    ['42 Studio', '4'],
    ['acme store', 'A'],
    ['!!!', '?'],
  ])('falls back to the first letter or digit of %j', (vendorName, initial) => {
    render(<VendorIcon vendorName={vendorName} />);

    expect(screen.getByRole('img', { name: vendorName }).textContent).toBe(initial);
  });

  it('draws the mark we ship, before any website icon', () => {
    render(<VendorIcon vendorName="LIDL SAGT DANKE 12345" vendorDomain="lidl.example" />);

    const mark = screen.getByRole('img', { name: 'LIDL SAGT DANKE 12345' });
    expect(mark.style.getPropertyValue('--vendor-mark')).toBe('url(/images/vendor-icons/lidl.svg)');
    // Without this class the mark is an invisible box.
    expect(mark.className).toContain('seneca-vendor-icon--mark');
  });

  it('gives a person named like a brand their letter', () => {
    render(<VendorIcon vendorName="Claude Martin" />);

    expect(screen.getByRole('img', { name: 'Claude Martin' }).textContent).toBe('C');
  });

  describe('with a logo of the payee’s own', () => {
    const logo = { logoUrl: '/uploads/payee-logos/a.webp', website: 'example.org' };
    const shown = () => screen.getByRole('img', { name: 'LIDL' });

    it('tries the picture, the website, the brand, in that order', () => {
      render(<VendorIcon vendorName="LIDL" logo={logo} />);

      expect(shown().getAttribute('src')).toMatch(/[^1]\/uploads\/payee-logos\/a\.webp$/);
      fireEvent.error(shown());
      expect(shown().getAttribute('src')).toMatch(/\/vendor-icons\/example\.org$/);
      fireEvent.error(shown());
      expect(shown().style.getPropertyValue('--vendor-mark')).toContain('lidl.svg');
    });

    it('tries a new picture after the old one failed', () => {
      const { rerender } = render(<VendorIcon vendorName="LIDL" logo={logo} />);
      fireEvent.error(shown());
      rerender(
        <VendorIcon vendorName="LIDL" logo={{ ...logo, logoUrl: '/uploads/payee-logos/b.webp' }} />,
      );

      expect(shown().getAttribute('src')).toMatch(/b\.webp$/);
    });

    it('keeps the brand while nothing was set', () => {
      render(<VendorIcon vendorName="LIDL" logo={{ logoUrl: null, website: null }} />);

      expect(shown().style.getPropertyValue('--vendor-mark')).toContain('lidl.svg');
    });
  });
});
