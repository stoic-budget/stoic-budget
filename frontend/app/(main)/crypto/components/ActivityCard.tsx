'use client';

import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { useState } from 'react';
import { TextTabs } from '@/app/components/ui/text-tabs';
import type { CryptoGains, CryptoTransaction } from '../hooks/useCrypto';
import { CryptoTransactionDrawer } from './CryptoTransactionDrawer';
import {
  CryptoTransactionsTable,
  type CryptoTransactionsTableLabels,
} from './CryptoTransactionsTable';
import { GainsBody, type GainsCardLabels, GainsControls } from './GainsCard';
import { NameAddressDialog, type NameAddressLabels } from './NameAddressDialog';

type ActivityTab = 'transactions' | 'gains';

type ActivityCardProps = {
  transactions: CryptoTransaction[];
  /** Null while the report loads: the tab stays, its body waits. */
  gains: CryptoGains | null;
  gainsYear: number | null;
  gainsYears: number[];
  onGainsYearChange: (year: number | null) => void;
  locale: string;
  money: (value: number) => string;
  labels: ActivityCardLabels;
};

export type ActivityCardLabels = {
  /** Accessible name of the tab switch. */
  tabs: string;
  /** `title` is the tab's label. */
  transactions: CryptoTransactionsTableLabels;
  /** `title` is the tab's label; `hint` sits under the tabs on this tab. */
  gains: GainsCardLabels;
  naming: NameAddressLabels;
};

/** Wallet activity in one card: the raw transfers, or the sales they add up to. */
export function ActivityCard({
  transactions,
  gains,
  gainsYear,
  gainsYears,
  onGainsYearChange,
  locale,
  money,
  labels,
}: ActivityCardProps): React.JSX.Element {
  const [tab, setTab] = useState<ActivityTab>('transactions');
  // The row stays in the drawer until its close animation is over.
  const [opened, setOpened] = useState<{ id: string | null; open: boolean }>({
    id: null,
    open: false,
  });
  const [naming, setNaming] = useState<CryptoTransaction | null>(null);

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, md: 3 } }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          flexWrap: 'wrap',
          minHeight: 40,
        }}
      >
        <TextTabs<ActivityTab>
          value={tab}
          onChange={setTab}
          ariaLabel={labels.tabs}
          options={[
            { value: 'transactions', label: labels.transactions.title },
            { value: 'gains', label: labels.gains.title },
          ]}
        />
        {tab === 'gains' && gains && (
          <GainsControls
            gains={gains}
            year={gainsYear}
            years={gainsYears}
            labels={labels.gains}
            onYearChange={onGainsYearChange}
          />
        )}
      </Box>

      <Box
        role="tabpanel"
        sx={{
          mt: 2,
          // A step above the app's 14px: these rows are read one by one, on a wide card.
          '& tbody .MuiTableCell-root': { fontSize: { md: 15 } },
          '& thead .MuiTableCell-root': { fontSize: { md: 14 } },
          // Both tables run from the tabs' left edge to the card's padding.
          '& th:first-of-type, & td:first-of-type': { pl: 0 },
          '& th:last-of-type, & td:last-of-type': { pr: 0 },
          // At the edge the scroll box would cut a focus ring drawn outside.
          '& td:is(:first-of-type, :last-of-type) :focus-visible': { outlineOffset: '-2px' },
        }}
      >
        {tab === 'transactions' ? (
          <CryptoTransactionsTable
            embedded
            transactions={transactions}
            labels={labels.transactions}
            locale={locale}
            onOpen={id => setOpened({ id, open: true })}
            onName={setNaming}
          />
        ) : (
          <>
            <Typography
              variant="body2"
              sx={{ fontSize: 13, color: 'var(--muted-foreground)', mb: 1.5 }}
            >
              {labels.gains.hint}
            </Typography>
            {gains && (
              <GainsBody gains={gains} labels={labels.gains} locale={locale} money={money} />
            )}
          </>
        )}
      </Box>
      <CryptoTransactionDrawer
        transactionId={opened.id}
        open={opened.open}
        onClose={() => setOpened(current => ({ ...current, open: false }))}
      />
      {naming && (
        <NameAddressDialog
          transaction={naming}
          labels={labels.naming}
          onClose={() => setNaming(null)}
        />
      )}
    </Paper>
  );
}
