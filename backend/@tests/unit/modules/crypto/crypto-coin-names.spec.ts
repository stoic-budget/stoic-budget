import { COINGECKO_IDS } from '../../../../src/modules/crypto/crypto.constants';
import { BUILT_IN_COIN_NAMES } from '../../../../src/modules/crypto/crypto-coin-names';

describe('BUILT_IN_COIN_NAMES', () => {
  it('names every built-in coin, and nothing else', () => {
    expect(Object.keys(BUILT_IN_COIN_NAMES).sort()).toEqual(Object.keys(COINGECKO_IDS).sort());
  });
});
