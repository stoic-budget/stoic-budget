import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CryptoGains } from '../hooks/useCrypto';
import { ActivityCard } from './ActivityCard';

// The drawer and the name dialog fetch; this card only lays out the tabs.
vi.mock('./CryptoTransactionDrawer', () => ({ CryptoTransactionDrawer: () => null }));
vi.mock('./NameAddressDialog', () => ({ NameAddressDialog: () => null }));

const transactionLabels = {
  title: 'Transactions',
  empty: 'No transactions yet',
  date: 'Date',
  wallet: 'Wallet',
  counterparty: 'Counterparty',
  amount: 'Amount',
  worth: 'Value',
  noPrice: 'No price',
  received: 'Received',
  sent: 'Sent',
  receivedFrom: 'Received from {counterparty}',
  sentTo: 'Sent to {counterparty}',
  openInExplorer: 'Open in {explorer}',
  nameAddress: 'Name address',
  renameAddress: 'Rename address',
};

const namingLabels = {
  name: 'Name address',
  rename: 'Rename address',
  field: 'Name',
  hint: 'Only this exact address gets the name.',
  failed: 'Could not save the name',
  startsCounting: 'This address will start counting. Past transfers that change: {count}. Count them?',
  startsCountingNone: 'This address will start counting.',
  joinAndCount: 'Join and count',
  save: 'Save',
  cancel: 'Cancel',
};

const gainLabels = {
  title: 'Realized gains',
  hint: 'Holding periods are shown as recorded.',
  empty: 'No sales recorded in this period',
  allYears: 'All time',
  asset: 'Asset',
  sold: 'Sold',
  acquired: 'Acquired',
  amount: 'Amount',
  proceeds: 'Proceeds',
  noPrice: 'No price',
  cost: 'Cost',
  gain: 'Realized',
  heldDays: 'Days held',
  exportCsv: 'Download CSV',
  basisIncomplete: 'Purchase unknown',
  basisIncompleteHint: 'Some coins arrived without a purchase behind them',
  acquiredUnknown: 'Unknown',
  totalRealized: 'Total realized',
  lotCount: '{count} lots',
  showUncovered: 'Show {count} rows without purchase data',
  hideUncovered: 'Hide rows without purchase data',
};

const gains: CryptoGains = {
  currency: 'EUR',
  incompleteCount: 0,
  disposals: [],
  proceeds: 0,
  cost: 0,
  gain: 0,
};

describe('ActivityCard', () => {
  it('switches between transactions and realized gains in one card', () => {
    render(
      <ActivityCard
        transactions={[]}
        gains={gains}
        gainsYear={null}
        gainsYears={[2026]}
        onGainsYearChange={vi.fn()}
        locale="en"
        money={value => `€${value}`}
        labels={{
          tabs: 'Wallet activity',
          transactions: transactionLabels,
          gains: gainLabels,
          naming: namingLabels,
        }}
      />,
    );

    expect(screen.getByText('No transactions yet')).toBeInTheDocument();
    // The year and the export belong to the gains tab only.
    expect(screen.queryByRole('button', { name: 'Download CSV' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Realized gains' }));

    expect(screen.getByRole('tab', { name: 'Realized gains' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('No sales recorded in this period')).toBeInTheDocument();
    expect(screen.getByText('Holding periods are shown as recorded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeInTheDocument();
    expect(screen.queryByText('No transactions yet')).not.toBeInTheDocument();
  });
});
