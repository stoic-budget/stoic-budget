import type { ReactNode } from 'react';
import type { ExtensionFeature, ExtensionSlotElement } from './slot-types';

/**
 * Paid-edition parts inside core pages. The open-source build has none, so
 * every slot renders nothing; a paid build copies its own version of this file
 * over this one. The places and their props are in `slot-types.ts`.
 */
export function ExtensionSlot(_props: ExtensionSlotElement): ReactNode {
  return null;
}

/** Extra rows of the dashboard's Taxes card. The card hides when it has no rows at all. */
export function useDashboardTaxRows(): ReactNode[] {
  return [];
}

/** What the paid edition adds, so core screens offer its switches only then. */
export const EXTENSION_FEATURES: ReadonlySet<ExtensionFeature> = new Set();
