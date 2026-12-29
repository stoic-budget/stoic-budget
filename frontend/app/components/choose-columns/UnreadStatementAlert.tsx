'use client';

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import { useIntlayer } from '@/app/i18n';
import { unreadFile, unreadWords } from '@/app/lib/unread-file';
import { ChooseColumnsButton } from './ChooseColumnsButton';
import { canChooseColumns } from './choose-columns';

/**
 * On the page of a statement that failed: the way out. A CSV or Excel file is
 * read by choosing its columns; a PDF locked with a password needs a copy
 * without it, a damaged one a fresh download, an unreadable one a new PDF
 * printed from a viewer.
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
    const words = unreadWords(unread, listText);
    return (
      <Alert severity="warning" sx={{ mb: 2 }}>
        <Box component="span" sx={{ fontWeight: 500 }}>
          {words.status}
        </Box>
        {' · '}
        {words.why}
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
