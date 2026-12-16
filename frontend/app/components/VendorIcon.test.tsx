import { render, screen } from '@testing-library/react';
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
});
