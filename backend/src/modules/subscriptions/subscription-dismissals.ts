import type { Repository } from 'typeorm';
import type { Subscription } from '../../entities/subscription.entity';
import type { Workspace } from '../../entities/workspace.entity';

const DISMISSED_VENDORS_KEY = 'dismissedSubscriptionVendors';

/** How detection groups a vendor's charges, and so how a dismissal recognizes them. */
export function subscriptionVendorKey(name: string): string {
  return name.toLowerCase().trim();
}

export function dismissedVendorsOf(settings: Record<string, unknown> | null | undefined) {
  const stored = settings?.[DISMISSED_VENDORS_KEY];
  return new Set<string>(Array.isArray(stored) ? stored : []);
}

/**
 * "Not a subscription" has to outlive the deleted row: the charges are still
 * there, and the next detection run would find them and suggest it again.
 * `payees` are the names its bank rows carry, for a subscription renamed since.
 */
export async function rememberDismissedVendors(
  workspaces: Repository<Workspace>,
  workspaceId: string,
  subscription: Pick<Subscription, 'vendorName' | 'vendorRaw'>,
  payees: Array<string | null> = [],
): Promise<void> {
  const names = [subscription.vendorName, subscription.vendorRaw, ...payees].flatMap(name =>
    name ? [subscriptionVendorKey(name)] : [],
  );
  // Added to what is stored now, in one statement: two at once both keep their vendor,
  // and neither writes back the workspace's other settings as it read them.
  await workspaces.query(
    `UPDATE workspaces
        SET settings = jsonb_set(
          COALESCE(settings, '{}'::jsonb),
          '{${DISMISSED_VENDORS_KEY}}',
          (SELECT COALESCE(jsonb_agg(DISTINCT vendor), '[]'::jsonb)
             FROM jsonb_array_elements(
               COALESCE(settings->'${DISMISSED_VENDORS_KEY}', '[]'::jsonb) || $2::jsonb
             ) AS vendor))
      WHERE id = $1`,
    [workspaceId, JSON.stringify(names)],
  );
}
