'use client';

import type { CSSProperties } from 'react';
import { apiBaseUrl } from '@/app/lib/api';
import { resolveVendorIcon } from '@/app/vendor-icons';
import { LogoAvatar } from './LogoAvatar';

export type VendorIconProps = {
  vendorName: string;
  vendorDomain?: string | null;
  size?: number;
};

/** The first letter or digit of the name: "ACME Store - Wireless Buds" is "A", never "AS". */
const initialsOf = (vendorName: string): string =>
  vendorName.match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase() ?? '?';

/**
 * A vendor's brand mark: a one-colour mark when we ship one, otherwise a favicon
 * through the API's icon proxy, otherwise initials. The proxy answers 404 for a
 * domain with no icon, which is what makes the image fall through to initials.
 */
export function VendorIcon({ vendorName, vendorDomain, size = 24 }: VendorIconProps) {
  const icon = resolveVendorIcon(vendorName);

  if (icon) {
    return (
      <span
        role="img"
        aria-label={vendorName}
        title={vendorName}
        className="seneca-vendor-icon seneca-vendor-icon--mark"
        style={{ width: size, height: size, '--vendor-mark': `url(${icon.src})` } as CSSProperties}
      />
    );
  }

  return (
    <LogoAvatar
      src={vendorDomain ? `${apiBaseUrl}/vendor-icons/${encodeURIComponent(vendorDomain)}` : null}
      alt={vendorName}
      size={size}
      className="seneca-vendor-icon seneca-vendor-icon--initials"
      imgClassName="seneca-vendor-icon"
      fallback={initialsOf(vendorName)}
    />
  );
}
