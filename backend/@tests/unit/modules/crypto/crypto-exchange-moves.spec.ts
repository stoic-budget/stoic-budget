import {
  isInternalMove,
  type MoveSide,
  matchExchangeMoves,
} from '@/modules/crypto/crypto-exchange-moves';
import { pairKey } from '@/modules/transactions/services/transfer-pairing.matcher';

/**
 * #695: an exchange withdrawal and its arrival in the own wallet are one move,
 * linked automatically only when the export names the transfer or the wallet.
 */
const MY_WALLET = '0x1111111111111111111111111111111111111111';
const ARRIVAL_HASH = '0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
const WITHDRAWAL: MoveSide = {
  id: 'coinbase-send',
  asset: 'ETH',
  amount: 1,
  direction: 'out',
  date: '2026-06-01',
  pairId: 'pair-1',
  text: `send — sent 1 eth to ${MY_WALLET}`,
};
const arrival = (fields: Partial<MoveSide> = {}): MoveSide => ({
  id: 'chain-arrival',
  asset: 'ETH',
  amount: 1,
  direction: 'in',
  date: '2026-06-01',
  pairId: null,
  hash: ARRIVAL_HASH,
  address: MY_WALLET,
  ...fields,
});
const ids = (pairs: ReturnType<typeof matchExchangeMoves>) =>
  pairs.map(pair => [pair.exchange.id, pair.chain.id]);

describe('matchExchangeMoves', () => {
  it('links a withdrawal the export says went to this wallet', () => {
    expect(ids(matchExchangeMoves([WITHDRAWAL], [arrival()]))).toEqual([
      ['coinbase-send', 'chain-arrival'],
    ]);
  });

  it('links on the export naming the chain transfer', () => {
    const named = { ...WITHDRAWAL, text: `withdraw — txid ${ARRIVAL_HASH}` };

    expect(matchExchangeMoves([named], [arrival({ address: undefined })])).toHaveLength(1);
  });

  it('with the hash named, allows the network fee up to 5% and two days either way', () => {
    const named = { ...WITHDRAWAL, text: `withdraw — txid ${ARRIVAL_HASH}` };

    expect(matchExchangeMoves([named], [arrival({ amount: 0.96, date: '2026-06-03' })])).toHaveLength(1);
    expect(matchExchangeMoves([named], [arrival({ date: '2026-05-30' })])).toHaveLength(1);
  });

  it('with only the address named, wants the strict fit: up to 2% short, the same day or the next', () => {
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ amount: 0.985, date: '2026-06-02' })])).toHaveLength(1);
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ amount: 0.96 })])).toEqual([]);
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ date: '2026-06-03' })])).toEqual([]);
  });

  it('with only the address named, does not take a receipt from before the coins left (N1)', () => {
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ amount: 0.97, date: '2026-05-30' })])).toEqual([]);
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ date: '2026-05-31' })])).toEqual([]);
  });

  it('links a deposit from the wallet the other way round', () => {
    const deposit = { ...WITHDRAWAL, direction: 'in' as const, amount: 0.9995, text: `receive — from ${MY_WALLET}` };

    expect(matchExchangeMoves([deposit], [arrival({ direction: 'out' })])).toHaveLength(1);
  });

  it('does not link an arrival that only fits: a client paying 0.99 ETH the next day', () => {
    const unnamed = { ...WITHDRAWAL, text: 'withdrawal' };

    expect(matchExchangeMoves([unnamed], [arrival({ amount: 0.99, date: '2026-06-02' })])).toEqual(
      [],
    );
  });

  it('does not link a USDC salary paid on the day USDC was withdrawn', () => {
    const usdc = { ...WITHDRAWAL, asset: 'USDC', amount: 1000, text: 'withdraw' };

    expect(matchExchangeMoves([usdc], [arrival({ asset: 'USDC', amount: 1000 })])).toEqual([]);
  });

  it.each([
    ['more arriving than was sent', arrival({ amount: 1.2 })],
    ['far less arriving than was sent', arrival({ amount: 0.9 })],
    ['an arrival without the wallet named', arrival({ hash: undefined, address: undefined })],
    ['another coin', arrival({ asset: 'BTC' })],
    ['the same direction', arrival({ direction: 'out' })],
    ['an arrival three days later', arrival({ date: '2026-06-04' })],
  ])('leaves alone %s', (_case, row) => {
    expect(matchExchangeMoves([WITHDRAWAL], [row])).toEqual([]);
  });

  it('leaves two named arrivals that both fit for the user to choose', () => {
    const second = arrival({ id: 'chain-arrival-2', amount: 0.99 });

    expect(matchExchangeMoves([WITHDRAWAL], [arrival(), second])).toEqual([]);
  });

  it('never takes a move inside the exchange for a withdrawal', () => {
    const internal = { ...WITHDRAWAL, text: `transfer between main and funding wallet ${MY_WALLET}` };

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
