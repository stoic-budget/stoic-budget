'use client';

import { useEffect } from 'react';
import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import { takeOpenWorkspaceLost } from '@/app/lib/open-workspace';

const NOTICE_ID = 'open-workspace-lost';

/**
 * A person sent here because the open workspace refused them is told why,
 * instead of finding themselves on another workspace with no word (#1786).
 * Long enough to read; the fixed id keeps a second run from showing it twice.
 */
export function useOpenWorkspaceLostNotice(): void {
  const t = useIntlayer('workspaceAccessLost');
  const notice = t.notice.value;

  useEffect(() => {
    if (takeOpenWorkspaceLost()) toast(notice, { id: NOTICE_ID, duration: 12_000 });
  }, [notice]);
}
