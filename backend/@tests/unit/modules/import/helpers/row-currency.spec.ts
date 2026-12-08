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
});
