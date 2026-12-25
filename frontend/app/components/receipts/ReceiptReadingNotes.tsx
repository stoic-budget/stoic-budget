'use client';

import { Alert, Box, Typography } from '@mui/material';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import { isReadingNote, useReceiptIssueLabel } from '@/app/lib/receipt-issue-label';

/**
 * What reading the receipt's file left out (pages past the limit, a page that
 * could not be read, a second receipt in the same PDF), so a missing figure
 * has a reason the person can see. Nothing when the reading left nothing out.
 */
export function ReceiptReadingNotes({ issues }: { issues: string[] }): React.ReactElement | null {
  const t = useIntlayer('receiptIssues');
  const issueLabel = useReceiptIssueLabel();
  const notes = issues.filter(isReadingNote);
  if (notes.length === 0) {
    return null;
  }
  return (
    <Box data-testid="receipt-reading-notes" component="section" sx={{ mt: 3 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 500, mb: 1 }}>
        {t.notesTitle.value}
      </Typography>
      {notes.map(note => (
        <Alert key={note} severity="warning" sx={{ mb: 1.5 }}>
          {issueLabel(note)}
        </Alert>
      ))}
    </Box>
  );
}
