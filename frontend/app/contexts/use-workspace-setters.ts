import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useIntlayer } from '@/app/i18n';
import type { Workspace, WorkspaceSetters } from './WorkspaceContext';

export function isVersion(workspace: Workspace | null | undefined): boolean {
  return workspace?.kind === 'version';
}

/**
 * The provider's state setters plus the error texts of the current language.
 * The texts sit behind a ref, so a language switch keeps the setters' identity
 * and does not re-create the callbacks built on them.
 */
export function useWorkspaceSetters(
  setters: Omit<WorkspaceSetters, 'text' | 'held'>,
  currentWorkspace: Workspace | null,
): WorkspaceSetters {
  // A refresh of a workspace already on screen must not swap the page for its loader.
  const held = useRef(currentWorkspace);
  // A layout effect: set in the same commit that shows the page, before anything can refresh.
  useLayoutEffect(() => {
    held.current = currentWorkspace;
  }, [currentWorkspace]);
  const t = useIntlayer('workspaceContext');
  const text = useRef(t);
  useEffect(() => {
    text.current = t;
  }, [t]);
  const [stable] = useState<WorkspaceSetters>(() => ({ ...setters, text, held }));
  return stable;
}
