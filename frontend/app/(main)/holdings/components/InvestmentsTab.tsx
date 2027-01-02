'use client';

import Skeleton from '@mui/material/Skeleton';
import { useState } from 'react';
import { AllocationMixCard } from '@/app/(main)/net-worth/components/AllocationMixCard';
import { InvestmentsCard } from '@/app/(main)/net-worth/components/InvestmentsCard';
import { useInvestments } from '@/app/(main)/net-worth/hooks/useInvestments';
import { HoldingsStart } from './HoldingsStart';
import { StatementImport } from './StatementImport';

interface InvestmentsTabProps {
  currency: string;
  locale: string;
  onMetalAdded: () => void;
}

/** The accounts with their holdings, or, while there are none, the ways to start. */
export function InvestmentsTab({ currency, locale, onMetalAdded }: InvestmentsTabProps) {
  const { accounts, isPending, error } = useInvestments();
  const [statement, setStatement] = useState<File | null>(null);

  if (isPending) return <Skeleton variant="rounded" height={240} />;

  return (
    <>
      {/* Metals alone have a mix too; the card is nothing while nothing is held. */}
      <AllocationMixCard locale={locale} excluded={[]} />
      {/* A failed read is not "no accounts": the card stays, and says what it did before. */}
      {accounts.length === 0 && !error ? (
        <HoldingsStart currency={currency} onStatement={setStatement} onMetalAdded={onMetalAdded} />
      ) : (
        <InvestmentsCard currency={currency} locale={locale} />
      )}
      {/* Outside the switch: making the account turns the tiles into the list mid-import. */}
      {statement && (
        <StatementImport file={statement} currency={currency} onDone={() => setStatement(null)} />
      )}
    </>
  );
}
