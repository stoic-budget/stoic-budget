'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import { useIntlayer } from '@/app/i18n';
import { ChooseColumnsButton } from './ChooseColumnsButton';
import { canChooseColumns } from './choose-columns';

/**
 * On the page of a statement that failed: the way out. A CSV or Excel file is
 * read by choosing its columns; a PDF locked with a password needs a copy
 * without it.
 */
export function UnreadStatementAlert({
  statement,
}: {
  statement: Parameters<typeof canChooseColumns>[0] & {
    id: string;
    parsingDetails?: { passwordRequired?: boolean | null } | null;
  };
}): React.JSX.Element | null {
  const t = useIntlayer('importWizard');
  const listText = useIntlayer('statementsListUi');
  if (statement.status === 'error' && statement.parsingDetails?.passwordRequired) {
    return (
      <Alert severity="warning" sx={{ mb: 2 }}>
        <Box component="span" sx={{ fontWeight: 500 }}>
          {listText.statusLocked}
        </Box>
        {' · '}
        {listText.lockedWhy}
      </Alert>
    );
  }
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
