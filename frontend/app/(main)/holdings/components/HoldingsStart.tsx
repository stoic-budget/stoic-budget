'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { TABULAR_FILE_ACCEPT } from '@/app/(main)/custom-tables/[id]/utils/tabularFileReader';
import { StartCard } from '@/app/(main)/custom-tables/components/StartCard';
import { AddAccountDialog } from '@/app/(main)/net-worth/components/AddAccountDialog';
import { AddLotDialog } from '@/app/(main)/net-worth/components/AddLotDialog';
import { useInvestments } from '@/app/(main)/net-worth/hooks/useInvestments';
import { useMetals } from '@/app/(main)/net-worth/hooks/useMetals';
import { Briefcase, CircleDollarSign, FileUp } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';

interface HoldingsStartProps {
  currency: string;
  onStatement: (file: File) => void;
  onMetalAdded: () => void;
}

/** No account yet: the three ways to put something here, each opening what already does it. */
export function HoldingsStart({ currency, onStatement, onMetalAdded }: HoldingsStartProps) {
  const t = useIntlayer('holdingsPage');
  const names = useIntlayer('netWorthPage');
  const investments = useInvestments();
  const metals = useMetals();
  const [adding, setAdding] = useState<'account' | 'metal' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Box data-testid="holdings-start">
      <Typography component="h2" sx={{ fontSize: 15, fontWeight: 500, mb: 1.5 }}>
        {t.add}
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
          gap: 1.5,
          maxWidth: 880,
        }}
      >
        <StartCard
          icon={<Briefcase />}
          name={t.account.value}
          description={t.accountHint.value}
          hasPopup="dialog"
          onClick={() => setAdding('account')}
        />
        <StartCard
          icon={<FileUp />}
          name={t.statement.value}
          description={t.statementHint.value}
          onClick={() => fileRef.current?.click()}
        />
        <StartCard
          icon={<CircleDollarSign />}
          name={names.metalsTitle.value}
          description={t.metalsHint.value}
          hasPopup="dialog"
          onClick={() => setAdding('metal')}
        />
      </Box>
      <Typography sx={{ color: 'var(--text-muted)', fontSize: 13, mt: 1.5 }}>{t.after}</Typography>

      <input
        ref={fileRef}
        type="file"
        accept={`${TABULAR_FILE_ACCEPT},.pdf`}
        hidden
        data-testid="holdings-statement-input"
        onChange={event => {
          const picked = event.target.files?.[0];
          event.target.value = '';
          if (picked) onStatement(picked);
        }}
      />
      <AddAccountDialog
        open={adding === 'account'}
        saving={investments.saving}
        onClose={() => setAdding(null)}
        onCreate={investments.createAccount}
      />
      <AddLotDialog
        open={adding === 'metal'}
        currency={currency}
        saving={metals.saving}
        onClose={() => setAdding(null)}
        onAdd={async input => {
          await metals.addLot(input);
          onMetalAdded();
        }}
      />
    </Box>
  );
}
