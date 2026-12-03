'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export const WORKSPACE_SECTIONS = ['general', 'invoicing', 'taxes'] as const;
export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number];

const isSection = (value: string | null): value is WorkspaceSection =>
  (WORKSPACE_SECTIONS as readonly (string | null)[]).includes(value);

/**
 * Which group of the workspace settings is open, kept in `?section=` so a link
 * can open the right one. A tax notification links with `?focus=tax:…` alone (links
 * already sent included), so that opens Taxes too.
 */
export function useWorkspaceSection(): [WorkspaceSection, (next: WorkspaceSection) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = params.get('section');
  const fromFocus = params.get('focus')?.startsWith('tax:') ? 'taxes' : 'general';
  const section = isSection(raw) ? raw : fromFocus;

  const setSection = (next: WorkspaceSection): void => {
    const query = new URLSearchParams(params.toString());
    // The highlight belonged to the link that brought the person here.
    query.delete('focus');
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
