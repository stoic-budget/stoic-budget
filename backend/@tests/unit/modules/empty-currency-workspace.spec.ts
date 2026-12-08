import { withConversions } from '../../../src/modules/transactions/helpers/list-conversion';
import { summaryRates } from '../../../src/modules/payables/summary-rates';

/**
 * A row with no currency is in the workspace currency on every screen, not the
 * installation default: the same row must not be priced two ways.
 */
describe('a row with no currency is read as the workspace currency', () => {
  it('the transaction list converts it from the workspace currency', async () => {
    const bulkConvert = vi.fn(async (items: Array<{ currency: string }>) =>
      items.map(() => ({ converted: 1, rate: 1 })),
    );
    await withConversions(
      { bulkConvert, workspaceCurrency: async () => 'KZT' } as never,
      [{ amount: 10, currency: '', transactionDate: new Date('2026-03-01') } as never],
      'USD',
      'ws-1',
    );

    // Shown in USD, but a row with no currency is in the workspace's own: KZT.
    expect(bulkConvert.mock.calls[0][0][0].currency).toBe('KZT');
  });

  it('the bills summary asks for no rate for it', async () => {
    const getRateOrNull = vi.fn(async () => 2);
    const { convert } = summaryRates(
      { getRateOrNull, workspaceTimeZone: async () => 'UTC' } as never,
      'KZT',
      'ws-1',
    );

    expect(await convert(100, '', new Date('2026-03-01'))).toBe(100);
    expect(getRateOrNull).not.toHaveBeenCalled();
  });
});
