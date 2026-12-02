import { lotEventsFromRows, type LotWallet } from '../../../../src/modules/crypto/crypto-lot-events';
import { computeBasisWithDisposals, disposalsByOwner } from '../../../../src/modules/crypto/crypto-lots';
import type { Transaction } from '../../../../src/entities/transaction.entity';

/**
 * #1215: a move between two members' wallets in the per-person view, and the
 * fee of a transfer in its owner's bucket.
 */
const WALLET_A = 'wallet-a';
const WALLET_B = 'wallet-b';
const ADDRESS_A = '0x1111111111111111111111111111111111111111';
const ADDRESS_B = '0x2222222222222222222222222222222222222222';
const OWNERS = new Map<string, string | null>([
  [WALLET_A, 'member-1'],
  [WALLET_B, 'member-2'],
]);
const wallet = (id: string, address: string): LotWallet =>
  ({ id, address, chainId: 1, balances: [], kind: 'address', createdAt: new Date('2026-01-01') }) as unknown as LotWallet;
const WALLETS = [wallet(WALLET_A, ADDRESS_A), wallet(WALLET_B, ADDRESS_B)];

const row = (fields: Record<string, unknown>): Transaction =>
  ({
    cryptoAsset: 'ETH',
    cryptoFeeAmount: null,
    cryptoFeeAsset: null,
    cryptoFeeFiat: null,
    transferPairId: null,
    cryptoLeg: null,
    ...fields,
  }) as unknown as Transaction;

const buy = row({
  id: 'buy',
  cryptoWalletId: WALLET_A,
  transactionType: 'income',
  transactionDate: '2026-01-01',
  cryptoAmount: '2',
  amount: '2000',
  counterpartyAccount: '0x9999999999999999999999999999999999999999',
});
const moveOut = row({
  id: 'move-out',
  cryptoWalletId: WALLET_A,
  transactionType: 'expense',
  transactionDate: '2026-03-01',
  cryptoAmount: '1',
  amount: '3000',
  counterpartyAccount: ADDRESS_B,
  cryptoFeeAmount: '0.01',
  cryptoFeeAsset: 'ETH',
  cryptoFeeFiat: '30',
});
const moveIn = row({
  id: 'move-in',
  cryptoWalletId: WALLET_B,
  transactionType: 'income',
  transactionDate: '2026-03-01',
  cryptoAmount: '1',
  amount: '3000',
  counterpartyAccount: ADDRESS_A,
});
const sale = row({
  id: 'sale',
  cryptoWalletId: WALLET_B,
  transactionType: 'expense',
  transactionDate: '2026-06-01',
  cryptoAmount: '1',
  amount: '2500',
  counterpartyAccount: '0x8888888888888888888888888888888888888888',
});
const ROWS = [buy, moveOut, moveIn, sale];

describe('per-person view of a move between two members', () => {
  it('keeps the workspace totals exactly as without the move', () => {
    const plain = computeBasisWithDisposals(lotEventsFromRows(ROWS, WALLETS));
    const withOwners = computeBasisWithDisposals(lotEventsFromRows(ROWS, WALLETS, OWNERS));

    expect(withOwners.disposals).toEqual(plain.disposals);
    expect(withOwners.byAsset).toEqual(plain.byAsset);
  });

  it('is no sale for the sender and backs the receiver with the sender cost and date', () => {
    const byOwner = disposalsByOwner(lotEventsFromRows(ROWS, WALLETS, OWNERS));

    const receiver = byOwner.get('member-2') ?? [];
    expect(receiver).toHaveLength(1);
    expect(receiver[0]).toMatchObject({
      amount: 1,
      cost: 1000,
      proceeds: 2500,
      gain: 1500,
      acquiredOn: '2026-01-01',
      costIncomplete: false,
    });
    // The sender sold nothing; only the gas of the move left their wallet.
    const sender = byOwner.get('member-1') ?? [];
    expect(sender.filter(disposal => disposal.amount >= 1)).toEqual([]);
  });

  it('adds up to the workspace gain', () => {
    const events = lotEventsFromRows(ROWS, WALLETS, OWNERS);
    const perPerson = [...disposalsByOwner(events).values()]
      .flat()
      .reduce((total, disposal) => total + disposal.gain, 0);
    const workspace = computeBasisWithDisposals(events).disposals.reduce(
      (total, disposal) => total + disposal.gain,
      0,
    );

    expect(Math.round(perPerson)).toBe(Math.round(workspace));
  });

  it('puts the fee of the move in the owner bucket of the paying wallet', () => {
    const fee = lotEventsFromRows(ROWS, WALLETS, OWNERS).find(
      event => event.direction === 'out' && event.amount === 0.01,
    );

    expect(fee?.owner).toBe('member-1');
  });

  it('flags the receiver sale when the sender coins were never bought in the books', () => {
    const rows = ROWS.filter(item => item !== buy);
    const sale2 = disposalsByOwner(lotEventsFromRows(rows, WALLETS, OWNERS)).get('member-2') ?? [];

    expect(sale2[0]).toMatchObject({ costIncomplete: true, uncoveredAmount: 1 });
  });

  it('does not carry between two wallets of the same member', () => {
    const owners = new Map<string, string | null>([
      [WALLET_A, 'member-1'],
      [WALLET_B, 'member-1'],
    ]);

    expect(lotEventsFromRows(ROWS, WALLETS, owners).some(event => event.carryTo)).toBe(false);
  });
});
