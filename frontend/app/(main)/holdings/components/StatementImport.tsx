'use client';

import { useRef, useState } from 'react';
import { AddAccountDialog } from '@/app/(main)/net-worth/components/AddAccountDialog';
import { useInvestments } from '@/app/(main)/net-worth/hooks/useInvestments';
import { setBrokerChecks } from '@/app/components/import-wizard/broker-checks-store';
import { ImportWizardDialog } from '@/app/components/import-wizard/ImportWizardDialog';

/**
 * A broker statement picked before there is any account: the account it goes to
 * is made first, then the usual import opens with it chosen.
 */
export function StatementImport({
  file,
  currency,
  onDone,
}: {
  file: File;
  currency: string;
  onDone: () => void;
}) {
  const { createAccount, saving, reload } = useInvestments();
  const [accountId, setAccountId] = useState<string | null>(null);
  // Read by the dialog's close, which runs right after the account is made.
  const created = useRef(false);

  if (accountId === null) {
    return (
      <AddAccountDialog
        open
        saving={saving}
        onClose={() => {
          if (!created.current) onDone();
        }}
        onCreate={async (name, kind) => {
          const account = await createAccount(name, kind);
          created.current = true;
          setAccountId(account.id);
        }}
      />
    );
  }
  return (
    <ImportWizardDialog
      isOpen
      file={file}
      fixedTarget="trades"
      account={{ id: accountId, currency, investment: true }}
      onImported={() => void reload()}
      onClose={() => {
        setBrokerChecks([]);
        onDone();
      }}
    />
  );
}
