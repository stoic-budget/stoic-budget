import { ownCurrency } from '../../../../src/modules/exchange-rates/own-currency';

const failing = (strictOnly = true) => ({
  workspaceCurrency: async (_id: string, strict?: boolean) => {
    if (strict || !strictOnly) throw new Error('database unavailable');
    return null;
  },
});

describe('ownCurrency', () => {
  it('keeps the code a row carries, even one that is not a currency', async () => {
    const rates = { workspaceCurrency: async () => 'KZT' };

    expect(await ownCurrency(rates, 'ws-1', 'eur')).toBe('EUR');
    expect(await ownCurrency(rates, 'ws-1', 'usdt')).toBe('USDT');
    expect(await ownCurrency(rates, 'ws-1', '')).toBe('KZT');
  });

  it('a read that cannot reach the workspace falls to the default; a write fails', async () => {
    const before = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'JPY';
    try {
      expect(await ownCurrency(failing(), 'ws-1')).toBe('JPY');
      await expect(ownCurrency(failing(), 'ws-1', undefined, true)).rejects.toThrow(
        'database unavailable',
      );
    } finally {
      if (before === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = before;
    }
  });
});
