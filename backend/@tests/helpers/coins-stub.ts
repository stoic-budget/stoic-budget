import { COINGECKO_IDS } from '../../src/modules/crypto/crypto.constants';

/** A coin resolver that knows the built-in coins only: what a workspace without own coins gets. */
export function builtInCoins() {
  return {
    resolve: vi.fn(async (_workspaceId: string, tickers: string[]) => ({
      ids: { ...COINGECKO_IDS },
      unknown: [...new Set(tickers.map(ticker => ticker.toUpperCase()))].filter(
        ticker => !COINGECKO_IDS[ticker],
      ),
      pending: [] as string[],
      matched: [] as Array<{ ticker: string; coingeckoId: string; name: string }>,
    })),
  };
}
