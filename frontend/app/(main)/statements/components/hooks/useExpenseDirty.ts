'use client';

import { useState } from 'react';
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
 * The form loads it again when the workspace currency arrives after opening
 * (a cold load of the "Add expense" shortcut), so it is taken again then too.
 * The opening date is the form's own: it is set when the page mounts, which
 * can be the day before the drawer opens.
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
  const currency = resolveDefaultCurrency(defaultCurrency);
  const [opened, setOpened] = useState<{ currency: string; date: string; snapshot: string } | null>(
    null,
  );
  if (open && opened?.currency !== currency) {
    const draft = peekManualPrefill() ?? createDefaultManualDraft(currency);
    const date = opened?.date ?? manualDate;
    setOpened({ currency, date, snapshot: JSON.stringify({ draft, date }) });
  } else if (!open && opened !== null) {
    setOpened(null);
  }
  if (!(open && opened?.currency === currency)) {
    return false;
  }
  return (
    files.length > 0 || JSON.stringify({ draft: manualDraft, date: manualDate }) !== opened.snapshot
  );
}
