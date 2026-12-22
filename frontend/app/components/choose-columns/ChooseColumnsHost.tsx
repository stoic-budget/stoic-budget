'use client';

import { useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { useRef } from 'react';
import { ImportWizardDialog } from '@/app/components/import-wizard/ImportWizardDialog';
import type { ImportRunResult } from '@/app/components/import-wizard/import-wizard-api';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { setChoosingColumns, useChoosingColumns } from './choose-columns-store';
import { useStoredSheet } from './useStoredSheet';

/** The import wizard on a statement's stored file, in place of that statement. */
function ChooseColumnsWizard({ statementId }: { statementId: string }): React.JSX.Element | null {
  const sheet = useStoredSheet(statementId, () => setChoosingColumns(null));
  const imported = useRef<ImportRunResult | null>(null);
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();

  // Lists refresh on close, not on import: the result and its Undo stay put.
  const close = () => {
    setChoosingColumns(null);
    const result = imported.current;
    if (!result) {
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['statements'] });
    invalidateFinancialData();
    // Its own page is now a trashed document: go to the one that took its place.
    const replacement = result.counts.created > 0 ? result.createdIds[0] : null;
    if (replacement && pathname?.startsWith(`/statements/${statementId}/`)) {
      router.replace(`/statements/${replacement}/edit`);
    }
  };

  return (
    sheet && (
      <ImportWizardDialog
        isOpen
        onClose={close}
        file={sheet.file}
        fixedTarget="transactions"
        account={sheet.from}
        onImported={result => {
          imported.current = result;
        }}
      />
    )
  );
}

export function ChooseColumnsHost(): React.JSX.Element | null {
  const statementId = useChoosingColumns();
  return statementId ? <ChooseColumnsWizard key={statementId} statementId={statementId} /> : null;
}
