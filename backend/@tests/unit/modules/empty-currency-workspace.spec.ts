import { withConversions } from '../../../src/modules/transactions/helpers/list-conversion';
import { summaryRates } from '../../../src/modules/payables/summary-rates';
import { normalizeCurrency } from '../../../src/modules/goals/goal-money.util';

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
      { bulkConvert } as never,
      [{ amount: 10, currency: '', transactionDate: new Date('2026-03-01') } as never],
      'KZT',
      'ws-1',
    );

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

  it('the goal helpers read it as the target', () => {
    expect(normalizeCurrency('', 'KZT')).toBe('KZT');
    expect(normalizeCurrency(null, 'KZT')).toBe('KZT');
    expect(normalizeCurrency('eur', 'KZT')).toBe('EUR');
  });
});
