'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import { useIntlayer } from '@/app/i18n';
import { unreadFile } from '@/app/lib/unread-file';
import { ChooseColumnsButton } from './ChooseColumnsButton';
import { canChooseColumns } from './choose-columns';

/**
 * On the page of a statement that failed: the way out. A CSV or Excel file is
 * read by choosing its columns; a PDF locked with a password needs a copy
 * without it, a damaged one a fresh download.
 */
export function UnreadStatementAlert({
  statement,
}: {
  statement: Parameters<typeof canChooseColumns>[0] & {
    id: string;
    parsingDetails?: Parameters<typeof unreadFile>[0];
  };
}): React.JSX.Element | null {
  const t = useIntlayer('importWizard');
  const listText = useIntlayer('statementsListUi');
  const unread = statement.status === 'error' ? unreadFile(statement.parsingDetails) : null;
  if (unread) {
    const locked = unread === 'locked';
    return (
      <Alert severity="warning" sx={{ mb: 2 }}>
        <Box component="span" sx={{ fontWeight: 500 }}>
          {locked ? listText.statusLocked : listText.statusDamaged}
        </Box>
        {' · '}
        {locked ? listText.lockedWhy : listText.damagedWhy}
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
