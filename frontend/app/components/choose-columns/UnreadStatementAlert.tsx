'use client';

import Alert from '@mui/material/Alert';
import { useIntlayer } from '@/app/i18n';
import { ChooseColumnsButton } from './ChooseColumnsButton';
import { canChooseColumns } from './choose-columns';

/** On the page of a CSV or Excel statement that failed: the way out. */
export function UnreadStatementAlert({
  statement,
}: {
  statement: Parameters<typeof canChooseColumns>[0] & { id: string };
}): React.JSX.Element | null {
  const t = useIntlayer('importWizard');
  if (statement.status !== 'error' || !canChooseColumns(statement)) {
    return null;
  }
  return (
    <Alert
      severity="warning"
      sx={{ mb: 2, flexWrap: 'wrap' }}
      action={<ChooseColumnsButton statementId={statement.id} />}
    >
      {t.unreadHint}
    </Alert>
  );
}
