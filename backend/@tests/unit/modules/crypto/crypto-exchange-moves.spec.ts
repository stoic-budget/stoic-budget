import {
  isInternalMove,
  type MoveSide,
  matchExchangeMoves,
} from '@/modules/crypto/crypto-exchange-moves';
import { pairKey } from '@/modules/transactions/services/transfer-pairing.matcher';

/**
 * #695: an exchange withdrawal and its arrival in the own wallet are one move,
 * linked automatically only when the export names the chain transfer's hash.
 */
const MY_WALLET = '0x1111111111111111111111111111111111111111';
const ARRIVAL_HASH = '0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
const WITHDRAWAL: MoveSide = {
  id: 'kraken-withdrawal',
  asset: 'ETH',
  amount: 1,
  direction: 'out',
  date: '2026-06-01',
  pairId: 'pair-1',
  text: `withdraw — txid ${ARRIVAL_HASH}`,
};
const arrival = (fields: Partial<MoveSide> = {}): MoveSide => ({
  id: 'chain-arrival',
  asset: 'ETH',
  amount: 1,
  direction: 'in',
  date: '2026-06-01',
  pairId: null,
  hash: ARRIVAL_HASH,
  ...fields,
});
const ids = (pairs: ReturnType<typeof matchExchangeMoves>) =>
  pairs.map(pair => [pair.exchange.id, pair.chain.id]);

describe('matchExchangeMoves', () => {
  it('links a withdrawal whose export names the chain transfer', () => {
    expect(ids(matchExchangeMoves([WITHDRAWAL], [arrival()]))).toEqual([
      ['kraken-withdrawal', 'chain-arrival'],
    ]);
  });

  it('allows the network fee up to 5% and two days either way', () => {
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ amount: 0.96, date: '2026-06-03' })])).toHaveLength(1);
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ date: '2026-05-30' })])).toHaveLength(1);
  });

  it('links a deposit from the wallet the other way round', () => {
    const deposit = { ...WITHDRAWAL, direction: 'in' as const, amount: 0.9995 };

    expect(matchExchangeMoves([deposit], [arrival({ direction: 'out' })])).toHaveLength(1);
  });

  it('does not link on the wallet address alone, however well it fits', () => {
    const toWallet = { ...WITHDRAWAL, text: `send — sent 1 eth to ${MY_WALLET}` };

    expect(matchExchangeMoves([toWallet], [arrival()])).toEqual([]);
  });

  it('does not link a USDC salary into the wallet the send names, on the day of the send', () => {
    const usdc = { ...WITHDRAWAL, asset: 'USDC', amount: 1000, text: `send — sent 1000 usdc to ${MY_WALLET}` };
    const salary = arrival({ asset: 'USDC', amount: 1000, hash: '0xb2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2' });

    expect(matchExchangeMoves([usdc], [salary])).toEqual([]);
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
    ['an arrival the export does not name', arrival({ hash: undefined })],
    ['another coin', arrival({ asset: 'BTC' })],
    ['the same direction', arrival({ direction: 'out' })],
    ['an arrival three days later', arrival({ date: '2026-06-04' })],
  ])('leaves alone %s', (_case, row) => {
    expect(matchExchangeMoves([WITHDRAWAL], [row])).toEqual([]);
  });

  it('leaves two named arrivals that both fit for the user to choose', () => {
    const otherHash = '0xc3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3';
    const both = { ...WITHDRAWAL, text: `withdraw — ${ARRIVAL_HASH} ${otherHash}` };
    const second = arrival({ id: 'chain-arrival-2', amount: 0.99, hash: otherHash });

    expect(matchExchangeMoves([both], [arrival(), second])).toEqual([]);
  });

  it('never takes a move inside the exchange for a withdrawal', () => {
    const internal = { ...WITHDRAWAL, text: `transfer between main and funding wallet ${ARRIVAL_HASH}` };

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
