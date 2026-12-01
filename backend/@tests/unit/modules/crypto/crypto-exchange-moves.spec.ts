import { type MoveSide, matchExchangeMoves } from '@/modules/crypto/crypto-exchange-moves';

/** #695: an exchange withdrawal and its arrival in the own wallet are one move. */
const WITHDRAWAL: MoveSide = {
  id: 'kraken-withdrawal',
  asset: 'ETH',
  amount: 1,
  direction: 'out',
  date: '2026-06-01',
  pairId: 'pair-1',
};
const arrival = (fields: Partial<MoveSide> = {}): MoveSide => ({
  id: 'chain-arrival',
  asset: 'ETH',
  amount: 1,
  direction: 'in',
  date: '2026-06-01',
  pairId: null,
  ...fields,
});

describe('matchExchangeMoves', () => {
  it('pairs a withdrawal with the arrival of the same coin', () => {
    expect(matchExchangeMoves([WITHDRAWAL], [arrival()])).toEqual([
      { exchange: WITHDRAWAL, chain: arrival() },
    ]);
  });

  it('allows the network fee to be missing from what arrived', () => {
    expect(matchExchangeMoves([WITHDRAWAL], [arrival({ amount: 0.9995 })])).toHaveLength(1);
  });

  it('pairs a deposit from the wallet the other way round', () => {
    const deposit = { ...WITHDRAWAL, direction: 'in' as const, amount: 0.9995 };
    const sent = arrival({ direction: 'out', amount: 1 });

    expect(matchExchangeMoves([deposit], [sent])).toHaveLength(1);
  });

  it.each([
    ['more arrived than was sent', arrival({ amount: 1.2 })],
    ['far less arrived than was sent', arrival({ amount: 0.5 })],
    ['another coin', arrival({ asset: 'BTC' })],
    ['the same direction', arrival({ direction: 'out' })],
    ['a week later', arrival({ date: '2026-06-08' })],
  ])('leaves alone %s', (_case, row) => {
    expect(matchExchangeMoves([WITHDRAWAL], [row])).toEqual([]);
  });

  it('uses each arrival once, the closest in date first', () => {
    const second = { ...WITHDRAWAL, id: 'kraken-withdrawal-2', date: '2026-06-02', pairId: 'pair-2' };
    const onTheDay = arrival();
    const nextDay = arrival({ id: 'chain-arrival-2', date: '2026-06-02' });

    const pairs = matchExchangeMoves([WITHDRAWAL, second], [nextDay, onTheDay]);

    expect(pairs.map(pair => [pair.exchange.id, pair.chain.id])).toEqual([
      ['kraken-withdrawal', 'chain-arrival'],
      ['kraken-withdrawal-2', 'chain-arrival-2'],
    ]);
  });
});
