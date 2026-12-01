import {
  isInternalMove,
  type MoveSide,
  matchExchangeMoves,
} from '@/modules/crypto/crypto-exchange-moves';
import { pairKey } from '@/modules/transactions/services/transfer-pairing.matcher';

/**
 * #695: an exchange withdrawal and its arrival in the own wallet are one move,
 * linked automatically only on strong evidence.
 */
const MY_WALLET = '0x1111111111111111111111111111111111111111';
const WITHDRAWAL: MoveSide = {
  id: 'kraken-withdrawal',
  asset: 'ETH',
  amount: 1,
  direction: 'out',
  date: '2026-06-01',
  pairId: 'pair-1',
  text: 'withdrawal',
};
const arrival = (fields: Partial<MoveSide> = {}): MoveSide => ({
  id: 'chain-arrival',
  asset: 'ETH',
  amount: 1,
  direction: 'in',
  date: '2026-06-01',
  pairId: null,
  names: ['0xarrival-hash-0000000000000000000000', MY_WALLET],
  ...fields,
});
const ids = (pairs: ReturnType<typeof matchExchangeMoves>) =>
  pairs.map(pair => [pair.exchange.id, pair.chain.id]);

describe('matchExchangeMoves', () => {
  it('links a withdrawal with the one arrival that fits, the same day or the next', () => {
    expect(ids(matchExchangeMoves([WITHDRAWAL], [arrival()]))).toEqual([
      ['kraken-withdrawal', 'chain-arrival'],
    ]);
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ date: '2026-06-02' })])).toHaveLength(1);
  });

  it('allows the network fee, up to 2%, to be missing from what arrived', () => {
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ amount: 0.985 })])).toHaveLength(1);
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ amount: 0.97 })])).toEqual([]);
  });

  it('links a deposit from the wallet the other way round', () => {
    const deposit = { ...WITHDRAWAL, direction: 'in' as const, amount: 0.9995, text: 'deposit' };

    expect(matchExchangeMoves([deposit], [arrival({ direction: 'out' })])).toHaveLength(1);
  });

  it.each([
    ['more arriving than was sent', arrival({ amount: 1.2 })],
    ['another coin', arrival({ asset: 'BTC' })],
    ['the same direction', arrival({ direction: 'out' })],
    ['an arrival the day before it left', arrival({ date: '2026-05-31' })],
    ['an arrival two days later', arrival({ date: '2026-06-03' })],
  ])('leaves alone %s', (_case, row) => {
    expect(matchExchangeMoves([WITHDRAWAL], [row])).toEqual([]);
  });

  it('leaves two arrivals that both fit for the user to choose', () => {
    const second = arrival({ id: 'chain-arrival-2', amount: 0.99 });

    expect(matchExchangeMoves([WITHDRAWAL], [arrival(), second])).toEqual([]);
  });

  it('leaves an arrival two withdrawals could explain', () => {
    const other = { ...WITHDRAWAL, id: 'kraken-withdrawal-2', pairId: 'pair-2', amount: 1.01 };

    expect(matchExchangeMoves([WITHDRAWAL, other], [arrival()])).toEqual([]);
  });

  it('links on the export naming the wallet, even when the fit alone is not enough', () => {
    const named = { ...WITHDRAWAL, text: `send — sent 1 eth to ${MY_WALLET}` };
    const late = arrival({ date: '2026-06-03', amount: 0.96 });

    expect(ids(matchExchangeMoves([named], [late, arrival({ id: 'other', names: [] })]))).toEqual([
      ['kraken-withdrawal', 'chain-arrival'],
    ]);
  });

  it('never takes a move inside the exchange for a withdrawal', () => {
    const internal = { ...WITHDRAWAL, text: 'transfer between main and funding wallet' };

    expect(matchExchangeMoves([internal], [arrival()])).toEqual([]);
  });

  it('does not link again what the user unlinked', () => {
    const rejected = new Set([pairKey(WITHDRAWAL.id, 'chain-arrival')]);

    expect(matchExchangeMoves([WITHDRAWAL], [arrival()], rejected)).toEqual([]);
  });
});

describe('isInternalMove', () => {
  it.each([
    ['Transfer Between Main and Funding Wallet', true],
    ['transfer', true],
    ['Exchange Withdrawal — moved to Pro', true],
    ['Withdraw', false],
    ['Send — Sent 1 ETH to a transfer address', false],
  ])('%s → %s', (text, internal) => {
    expect(isInternalMove(text.toLowerCase())).toBe(internal);
  });
});
