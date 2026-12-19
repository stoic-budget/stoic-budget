'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useMemo, useState } from 'react';
import { AccountFormDrawer } from '@/app/(main)/accounts/components/AccountFormDrawer';
import { statementPeriod } from '@/app/(main)/accounts/components/LinkStatementsDrawer';
import { Select } from '@/app/components/ui/select';
import { useIntlayer, useLocale } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import { formFromStatement, useUploadedStatementPrompt } from '../hooks/useUploadedStatementPrompt';

/**
 * Right after an upload, once the statement is read and no account holds it: asks
 * which account it is. Pick one, make one from the file, or decide later.
 */
export function UploadedStatementAccountPrompt(): React.JSX.Element | null {
  const t = useIntlayer('uploadedStatementAccount');
  const tAccounts = useIntlayer('accountsPage');
  const { locale } = useLocale();
  const prompt = useUploadedStatementPrompt(tAccounts.failed.value);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const { statement } = prompt;
  const accountWithNumber = tAccounts.accountWithNumber.value;
  // Stable while open: the drawer starts over whenever `initial` changes.
  const initial = useMemo(
    () => (statement ? formFromStatement(statement, accountWithNumber) : null),
    [statement, accountWithNumber],
  );

  if (!(statement && initial)) {
    return null;
  }
  const wanted = picked[statement.id] ?? statement.suggestedWalletId ?? '';
  // An inactive or other-currency suggestion is not in the list: nothing is chosen then.
  const choice = prompt.options.some(account => account.id === wanted) ? wanted : '';
  return (
    <>
      <Box
        role="region"
        aria-live="polite"
        aria-label={t.title.value}
        sx={{
          position: 'fixed',
          right: 16,
          bottom: 16,
          zIndex: 1300,
          width: 'min(360px, calc(100vw - 32px))',
          display: 'grid',
          gap: 1.5,
          p: 2,
          borderRadius: tokens.radius.lg,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          boxShadow: 3,
        }}
      >
        <Box sx={{ display: 'grid', gap: 0.5 }}>
          <Box sx={{ fontWeight: 600 }}>{t.title}</Box>
          <Box sx={{ fontSize: 13, color: 'text.secondary' }}>
            {[statement.fileName, statementPeriod(statement, locale), statement.currency]
              .filter(Boolean)
              .join(' · ')}
          </Box>
        </Box>
        {prompt.options.length > 0 && (
          <Select
            size="small"
            fullWidth
            aria-label={t.choose.value}
            value={choice}
            options={[
              { value: '', label: t.choose.value },
              ...prompt.options.map(account => ({ value: account.id, label: account.name })),
            ]}
            onChange={value => setPicked(prev => ({ ...prev, [statement.id]: value }))}
          />
        )}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <Button variant="text" onClick={prompt.later} disabled={prompt.saving}>
            {tAccounts.noAccountOption}
          </Button>
          <Button variant="outlined" onClick={prompt.startCreating} disabled={prompt.saving}>
            {tAccounts.addAccount}
          </Button>
          {prompt.options.length > 0 && (
            <Button
              variant="contained"
              onClick={() => void prompt.attach(choice)}
              disabled={prompt.saving || !choice}
            >
              {tAccounts.linkSave}
            </Button>
          )}
        </Box>
      </Box>
      <AccountFormDrawer
        open={prompt.creating !== null}
        editing={false}
        initial={initial}
        saving={prompt.saving}
        onClose={prompt.stopCreating}
        onSave={form => void prompt.create(form)}
      />
    </>
  );
}
