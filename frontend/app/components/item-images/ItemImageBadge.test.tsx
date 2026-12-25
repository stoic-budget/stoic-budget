// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ItemImageBadge } from './ItemImageBadge';

const { icons, image, vendor } = vi.hoisted(() => ({
  icons: { current: null as boolean | null },
  image: { current: null as null | { subjectId: string; url: string; label: string | null } },
  vendor: {
    current: null as null | {
      subjectId: string;
      name: string;
      domain: string | null;
      logoUrl?: string;
      website?: string;
    },
  },
}));
vi.mock('@/app/hooks/useWebsiteIcons', () => ({ useWebsiteIcons: () => icons.current }));
vi.mock('./useItemImage', () => ({
  useItemVisual: () => ({ data: { image: image.current, vendor: vendor.current } }),
  itemImageSrc: (stored: { url: string }) => `http://api.example.com${stored.url}`,
}));

const ID = '11111111-1111-4111-8111-111111111111';

describe('ItemImageBadge', () => {
  beforeEach(() => {
    icons.current = true;
    image.current = null;
    vendor.current = null;
  });

  it('keeps the category badge while there is no picture', () => {
    render(<ItemImageBadge transactionId={ID} size={36}>category</ItemImageBadge>);

    expect(screen.getByText('category')).toBeInTheDocument();
  });

  it('shows the picture in its place', () => {
    image.current = { subjectId: ID, url: '/uploads/item-images/a.png', label: 'Example Mini' };
    render(<ItemImageBadge transactionId={ID} size={36}>category</ItemImageBadge>);

    expect(screen.queryByText('category')).toBeNull();
    expect(screen.getByAltText('Example Mini')).toHaveAttribute(
      'src',
      'http://api.example.com/uploads/item-images/a.png',
    );
  });

  it('shows the mark of the subscription the transaction paid', () => {
    vendor.current = { subjectId: ID, name: 'Example Stream', domain: 'example.com' };
    render(<ItemImageBadge transactionId={ID} size={36}>category</ItemImageBadge>);

    expect(screen.queryByText('category')).toBeNull();
    expect(screen.getByRole('img', { name: 'Example Stream' })).toBeInTheDocument();
  });

  it.each([
    ['a subscription with a site', false, { domain: 'example.com' }],
    ['a payee with a website', false, { domain: null, website: 'example.com' }],
    ['a site, before the server said whether icons are on', null, { domain: 'example.com' }],
  ])('keeps the category without website icons: %s', (_, enabled, site) => {
    icons.current = enabled;
    vendor.current = { subjectId: ID, name: 'Example Stream', ...site };
    render(<ItemImageBadge transactionId={ID} size={36}>category</ItemImageBadge>);

    expect(screen.getByText('category')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it.each([
    ['an uploaded logo', { name: 'Example Stream', logoUrl: '/uploads/payee-logos/a.webp' }],
    ['a mark we ship', { name: 'LIDL' }],
  ])('shows %s without website icons', (_, shown) => {
    icons.current = false;
    vendor.current = { subjectId: ID, domain: 'example.com', ...shown };
    render(<ItemImageBadge transactionId={ID} size={36}>category</ItemImageBadge>);

    expect(screen.queryByText('category')).toBeNull();
    expect(screen.getByRole('img', { name: shown.name })).toBeInTheDocument();
  });

  it('keeps the category for a vendor it could only draw as initials', () => {
    vendor.current = { subjectId: ID, name: 'Example Stream', domain: null };
    render(<ItemImageBadge transactionId={ID} size={36}>category</ItemImageBadge>);

    expect(screen.getByText('category')).toBeInTheDocument();
  });
});
