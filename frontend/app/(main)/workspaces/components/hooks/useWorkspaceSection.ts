'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export const WORKSPACE_SECTIONS = ['general', 'invoicing', 'taxes'] as const;
export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number];

const isSection = (value: string | null): value is WorkspaceSection =>
  (WORKSPACE_SECTIONS as readonly (string | null)[]).includes(value);

/**
 * Which group of the workspace settings is open, kept in `?section=` so a link
 * (an invoice that lacks the business address, a tax hint) can open the right one.
 */
export function useWorkspaceSection(): [WorkspaceSection, (next: WorkspaceSection) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get('section');
  const section = isSection(raw) ? raw : 'general';

  const setSection = (next: WorkspaceSection): void => {
    const query = new URLSearchParams(params.toString());
    if (next === 'general') {
      query.delete('section');
    } else {
      query.set('section', next);
    }
    const search = query.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };

  return [section, setSection];
}
