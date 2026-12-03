'use client';

import { useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, FileUp } from '@/app/components/icons';
import { AppImportButton } from '@/app/components/import-wizard/app-import/AppImportButton';
import { ImportFromFileButton } from '@/app/components/import-wizard/ImportFromFileButton';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';

/**
 * The rarer ways in, kept out of the page header: a bank export (CSV, XLSX)
 * through the import wizard, and the exports of another budgeting app. They
 * sit quietly under the upload zone; their dialogs open over the drawer.
 */
export function ScanImportLinks(): React.JSX.Element {
  const queryClient = useQueryClient();
  const link = (open: () => void, label: string, icon: React.ReactNode) => (
    <ReadOnlyHint>
      <button type="button" className="seneca-expense-drawer__import-link" onClick={open}>
        {icon}
        {label}
      </button>
    </ReadOnlyHint>
  );

  return (
    <div className="seneca-expense-drawer__import-links">
      <ImportFromFileButton
        target="transactions"
        onImported={() => void queryClient.invalidateQueries({ queryKey: ['statements'] })}
        renderTrigger={(open, label) =>
          link(open, label, <FileSpreadsheet size={14} aria-hidden />)
        }
      />
      <AppImportButton
        renderTrigger={(open, label) => link(open, label, <FileUp size={14} aria-hidden />)}
      />
    </div>
  );
}
