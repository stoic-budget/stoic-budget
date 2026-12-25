import type { ItemVendor } from '@/app/lib/contracts';
import { resolveVendorIcon } from '@/app/vendor-icons';

/**
 * Whether a vendor has more to show than its first letter. Its website counts
 * only while the server fetches website icons (`useWebsiteIcons`).
 */
export const vendorHasPicture = (vendor: ItemVendor, websiteIcons: boolean | null): boolean =>
  Boolean(
    vendor.logoUrl ||
      (websiteIcons && (vendor.website || vendor.domain)) ||
      resolveVendorIcon(vendor.name),
  );
