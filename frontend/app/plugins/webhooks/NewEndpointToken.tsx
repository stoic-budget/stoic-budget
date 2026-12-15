'use client';

import { Box, Typography } from '@mui/material';
import type React from 'react';
import { Button } from '@/app/components/ui/button';
import { useIntlayer } from '@/app/i18n';
import { CodeLine } from './webhook-ui';

/** Shown once after an endpoint is created: its token and the full upload URLs. */
export function NewEndpointToken({
  token,
  urls,
  onCopy,
  onDismiss,
}: {
  token: string;
  urls: { statements: string; receipts: string } | null;
  onCopy: (value: string) => void;
  onDismiss: () => void;
}): React.JSX.Element {
  const t = useIntlayer('webhooksDrawer');
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        p: 2,
        borderRadius: '12px',
        background: 'var(--primary-50)',
        border: '1px solid var(--border)',
      }}
    >
      <Typography sx={{ fontSize: 14, fontWeight: 500, color: 'var(--foreground)' }}>
        {t.tokenOnce}
      </Typography>
      <CodeLine value={token} copyLabel={t.toasts.tokenCopied.value} onCopy={onCopy} />
      {urls ? (
        <>
          <CodeLine
            label={t.statementsUrl}
            value={urls.statements}
            copyLabel={t.statementsUrl.value}
            onCopy={onCopy}
          />
          <CodeLine
            label={t.receiptsUrl}
            value={urls.receipts}
            copyLabel={t.receiptsUrl.value}
            onCopy={onCopy}
          />
        </>
      ) : null}
      <Box>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {t.dismiss}
        </Button>
      </Box>
    </Box>
  );
}
