import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';

/**
 * `GET /vendor-icons/:domain`. The service checks it is a domain name and
 * answers its own VENDOR_ICON_DOMAIN_INVALID, so the schema only names the key.
 */
export const VendorIconParams = Schema.Struct({ domain: Schema.String });
export type VendorIconParams = Wire<typeof VendorIconParams>;

/**
 * `GET /vendor-icons`: whether this server fetches website icons. Off unless
 * the administrator set WEBSITE_ICONS_ENABLED=true, so the payee screen can say
 * why a website shows no icon.
 */
export const WebsiteIconsStatus = Schema.Struct({ enabled: Schema.Boolean });
export type WebsiteIconsStatus = Wire<typeof WebsiteIconsStatus>;
