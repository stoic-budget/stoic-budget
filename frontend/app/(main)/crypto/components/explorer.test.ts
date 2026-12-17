import { describe, expect, it } from 'vitest';
import type { CryptoTransaction } from '../hooks/useCrypto';
import { explorerLinks } from './explorer';

const row = (walletChainName: string, counterparty: string | null): CryptoTransaction => ({
  id: 'tx-1',
  date: '2026-10-07T12:00:00',
  walletId: 'w1',
  walletLabel: null,
  walletAddress: null,
  walletChainName,
  direction: 'out',
  asset: 'ETH',
  cryptoAmount: '1',
  amount: 1,
  currency: 'USD',
  counterparty,
  addressName: null,
  txHash: '0xabc',
});

describe('explorerLinks', () => {
  it.each([
    ['Ethereum', 'https://etherscan.io/tx/', 'https://etherscan.io/address/'],
    ['Base', 'https://basescan.org/tx/', 'https://basescan.org/address/'],
    ['Arbitrum', 'https://arbiscan.io/tx/', 'https://arbiscan.io/address/'],
    ['Optimism', 'https://optimistic.etherscan.io/tx/', 'https://optimistic.etherscan.io/address/'],
    ['Polygon', 'https://polygonscan.com/tx/', 'https://polygonscan.com/address/'],
    ['Tron', 'https://tronscan.org/#/transaction/', 'https://tronscan.org/#/address/'],
    ['Bitcoin', 'https://mempool.space/tx/', 'https://mempool.space/address/'],
    ['Solana', 'https://solscan.io/tx/', 'https://solscan.io/account/'],
  ])('sends %s to its own explorer', (chain, transaction, address) => {
    // Any supported address: the chain of the row picks the site, not the address.
    const other = `0x${'a'.repeat(40)}`;

    expect(explorerLinks(row(chain, other))).toMatchObject({
      transaction: `${transaction}0xabc`,
      counterparty: `${address}${other}`,
    });
  });

  it('keeps the transaction link when the other side is not an address', () => {
    const links = explorerLinks(row('Ethereum', 'Unknown address'));

    expect(links?.transaction).toBe('https://etherscan.io/tx/0xabc');
    expect(links?.counterparty).toBeNull();
  });

  it('has nothing for a chain it does not know', () => {
    expect(explorerLinks(row('Elsewhere', null))).toBeNull();
  });
});
