import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { tokenColor } from '@/app/test/theme-tokens';
import type { CryptoTransaction } from '../hooks/useCrypto';
import { CryptoTransactionsTable } from './CryptoTransactionsTable';

const labels = {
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
};

const base: CryptoTransaction = {
  id: 'tx-1',
  // Local noon: the table shows the viewer's day, whatever zone the test runs in.
  date: '2026-10-07T12:00:00',
  walletId: 'w1',
  walletLabel: 'Tron',
  walletAddress: 'TWBPxxxxxxxxxxxxxxxxxxxxxxxxxxW1JJ',
  walletChainName: 'Tron',
  direction: 'in',
  asset: 'USDT',
  cryptoAmount: '12.5',
  amount: 12.5,
  currency: 'USD',
  counterparty: 'TWBPuiVYJNx7vsp1VsZvDZRxtyZr7nW1JJ',
  txHash: null,
};

describe('CryptoTransactionsTable', () => {
  it('says who the coins came from or went to on one line', () => {
    render(
      <CryptoTransactionsTable
        embedded
        locale="en"
        labels={labels}
        transactions={[
          base,
          {
            ...base,
            id: 'tx-2',
            direction: 'out',
            counterparty: '0x2a52aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2da6',
          },
        ]}
      />,
    );

    expect(screen.getByText(/^Received from TWBP.+W1JJ$/)).toBeInTheDocument();
    expect(screen.getByText(/^Sent to 0x2a52.+2da6$/)).toBeInTheDocument();
    expect(screen.queryByText('Received')).not.toBeInTheDocument();
  });

  it('shows the wallet once, the date short, and incoming coins in sage', () => {
    render(
      <CryptoTransactionsTable embedded locale="en" labels={labels} transactions={[base]} />,
    );

    // Name and network are both "Tron": said once, not twice.
    expect(screen.getAllByText('Tron')).toHaveLength(1);
    expect(screen.getByText('Oct 7, 2026')).toBeInTheDocument();
    expect(screen.getByText(/\+12\.5 USDT/)).toHaveStyle({ color: tokenColor('--money-up') });
    // No frame or title of its own inside another card.
    expect(screen.queryByText('Transactions')).not.toBeInTheDocument();
  });

  it('says plainly what happened when the other side is unknown', () => {
    render(
      <CryptoTransactionsTable
        locale="en"
        labels={labels}
        transactions={[{ ...base, direction: 'out', counterparty: null }]}
      />,
    );

    expect(screen.getByText('Sent')).toBeInTheDocument();
    expect(screen.getByText('Transactions')).toBeInTheDocument();
  });

  it('says a transfer has no price instead of showing it as worth nothing (#692)', () => {
    render(
      <CryptoTransactionsTable
        embedded
        locale="en"
        labels={labels}
        transactions={[{ ...base, cryptoAmount: '10', asset: 'ETH', amount: null }]}
      />,
    );

    expect(screen.getByText('No price')).toBeInTheDocument();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
  });

  it('leads from the address and the row to the explorer of its own chain', () => {
    render(
      <CryptoTransactionsTable
        embedded
        locale="en"
        labels={labels}
        transactions={[{ ...base, txHash: 'abc123' }]}
      />,
    );

    expect(screen.getByRole('link', { name: /TWBP.+W1JJ/ })).toHaveAttribute(
      'href',
      `https://tronscan.org/#/address/${base.counterparty}`,
    );
    const row = screen.getByRole('link', { name: 'Open in Tronscan' });
    expect(row).toHaveAttribute('href', 'https://tronscan.org/#/transaction/abc123');
    expect(row).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('offers no link where no explorer has the row', () => {
    render(
      <CryptoTransactionsTable
        embedded
        locale="en"
        labels={labels}
        transactions={[
          base,
          { ...base, id: 'tx-2', txHash: 'csv:binance:0f', counterparty: 'Binance' },
        ]}
      />,
    );

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    // Nor an empty column for the missing icons: Value is the last one.
    expect(screen.getAllByRole('columnheader').at(-1)).toHaveTextContent('Value');
  });
});
