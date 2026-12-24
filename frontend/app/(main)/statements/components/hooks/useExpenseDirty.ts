'use client';

import { useState } from 'react';
import { localToday } from '@/app/lib/local-today';
import { peekManualPrefill } from '@/app/lib/manual-expense-prefill';
import {
  createDefaultManualDraft,
  type ManualExpenseDraft,
  resolveDefaultCurrency,
} from '@/app/lib/statement-expense-drawer';

/**
 * Whether the expense drawer holds something the person put in since it opened:
 * a file, or a draft or date unlike the one it opened with. A duplicated row
 * opens filled in, and that alone is not an edit. The opening draft is the one
 * the form loads on open (a duplicate's copy, else the empty one), taken here
 * rather than from the form, which fills itself in an effect a render later.
 */
export function useExpenseDirty({
  open,
  files,
  manualDraft,
  manualDate,
  defaultCurrency,
}: {
  open: boolean;
  files: readonly File[];
  manualDraft: ManualExpenseDraft;
  manualDate: string;
  defaultCurrency?: string | null;
}): boolean {
  const [opened, setOpened] = useState<string | null>(null);
  if (open && opened === null) {
    const draft =
      peekManualPrefill() ?? createDefaultManualDraft(resolveDefaultCurrency(defaultCurrency));
    setOpened(JSON.stringify({ draft, date: localToday() }));
  } else if (!open && opened !== null) {
    setOpened(null);
  }
  if (!(open && opened !== null)) {
    return false;
  }
  return files.length > 0 || JSON.stringify({ draft: manualDraft, date: manualDate }) !== opened;
}
