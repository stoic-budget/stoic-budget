import { rowCurrency } from '../../../../../src/modules/import/helpers/row-currency';
import { resetWorkspaceZoneCache } from '../../../../../src/common/utils/workspace-time-zone.util';

const workspaces = (currency: string | null) => ({ findOne: async () => ({ currency }) });

describe('rowCurrency', () => {
  beforeEach(() => resetWorkspaceZoneCache());

  it('keeps the row code, then the statement code, then the workspace currency', async () => {
    const session = { workspaceId: 'ws-1', statement: { currency: 'gbp' } };

    expect(await rowCurrency(workspaces('KZT'), session, { currency: 'eur' })).toBe('EUR');
    expect(await rowCurrency(workspaces('KZT'), session, { currency: '' })).toBe('GBP');
    expect(await rowCurrency(workspaces('KZT'), { workspaceId: 'ws-1' }, {})).toBe('KZT');
  });

  it('keeps a code that is not a currency instead of saving the installation default', async () => {
    const session = { workspaceId: 'ws-1', statement: null };

    expect(await rowCurrency(workspaces('KZT'), session, { currency: 'usdt' })).toBe('USDT');
  });

  it('reads the workspace once per import, and a failed read fails the write', async () => {
    let reads = 0;
    const counting = { findOne: async () => ({ currency: (reads += 1) && 'KZT' }) };
    const session = { workspaceId: 'ws-1' };

    await rowCurrency(counting, session, {});
    await rowCurrency(counting, session, {});
    expect(reads).toBe(1);

    const failing = {
      findOne: async () => {
        throw new Error('database unavailable');
      },
    };
    await expect(rowCurrency(failing, { workspaceId: 'ws-2' }, {})).rejects.toThrow(
      'database unavailable',
    );
  });
});
