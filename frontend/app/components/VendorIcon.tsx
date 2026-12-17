'use client';

import { type CSSProperties, type ReactNode, useState } from 'react';
import { apiBaseUrl } from '@/app/lib/api';
import type { PayeeLogo } from '@/app/lib/contracts';
import { uploadSrc } from '@/app/lib/upload-src';
import { resolveVendorIcon } from '@/app/vendor-icons';
import { LogoAvatar } from './LogoAvatar';

export type VendorIconProps = {
  vendorName: string;
  /** A website found for the vendor: its subscription's, or its name when that is one. */
  vendorDomain?: string | null;
  /** The logo someone gave the payee, over any mark found for its name. */
  logo?: PayeeLogo | null;
  size?: number;
};

/** The first letter or digit of the name: "ACME Store - Wireless Buds" is "A", never "AS". */
const initialsOf = (vendorName: string): string =>
  vendorName.match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase() ?? '?';

const websiteIconSrc = (domain: string): string =>
  `${apiBaseUrl}/vendor-icons/${encodeURIComponent(domain)}`;

/** A picture, or what stands in for it once it fails to load. */
function PictureOr({
  src,
  alt,
  size,
  children,
}: {
  src: string;
  alt: string;
  size: number;
  children: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <>{children}</>;
  }
  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      className="seneca-vendor-icon"
      onError={() => setFailed(true)}
    />
  );
}

/**
 * Who a row or a page is about, as a picture: the logo someone uploaded, the
 * icon of the website they set, then the mark found for the name. Each one that
 * does not load gives way to the next.
 */
export function VendorIcon({ logo, ...found }: VendorIconProps) {
  const { vendorName, size = 24 } = found;
  const chosen = [
    logo?.logoUrl ? uploadSrc(logo.logoUrl) : null,
    logo?.website ? websiteIconSrc(logo.website) : null,
  ].filter(src => src !== null);
  return chosen.reduceRight<React.JSX.Element>(
    (next, src) => (
      // Keyed, so a new picture is tried even after the old one failed.
      <PictureOr key={src} src={src} alt={vendorName} size={size}>
        {next}
      </PictureOr>
    ),
    <FoundMark {...found} />,
  );
}

/**
 * A vendor's brand mark: a one-colour mark when we ship one, otherwise a favicon
 * through the API's icon proxy, otherwise initials. The proxy answers 404 for a
 * domain with no icon, which is what makes the image fall through to initials.
 */
function FoundMark({ vendorName, vendorDomain, size = 24 }: Omit<VendorIconProps, 'logo'>) {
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
      src={vendorDomain ? websiteIconSrc(vendorDomain) : null}
      alt={vendorName}
      size={size}
      className="seneca-vendor-icon seneca-vendor-icon--initials"
      imgClassName="seneca-vendor-icon"
      fallback={initialsOf(vendorName)}
    />
  );
}
