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
  txHash: '0xabc',
});

describe('explorerLinks', () => {
  it('sends each chain to its own explorer', () => {
    const chains = ['Ethereum', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Tron', 'Bitcoin', 'Solana'];
    const hosts = chains.map(
      chain => new URL(explorerLinks(row(chain, null))?.transaction ?? '').host,
    );

    expect(hosts).toEqual([
      'etherscan.io',
      'basescan.org',
      'arbiscan.io',
      'optimistic.etherscan.io',
      'polygonscan.com',
      'tronscan.org',
      'mempool.space',
      'solscan.io',
    ]);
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
