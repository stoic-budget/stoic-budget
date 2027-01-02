import type { Mock } from 'vitest';
import { accountOfImport } from '../../../src/modules/entity-imports/targets/import-account';
import type { ImportContext } from '../../../src/modules/entity-imports/targets/target.types';
import { linkedSources } from '../../../src/modules/wallets/linked-sources';

vi.mock('../../../src/modules/wallets/linked-sources', () => ({ linkedSources: vi.fn() }));

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const SOURCE = 'other|date description amount';
const cadAccount = { id: 'w-cad', currency: 'CAD', isActive: true, ownerMemberId: null };

/** No account chosen; earlier imports with the same header row went to the CAD account. */
const linkedToCad = () => {
  (linkedSources as Mock).mockResolvedValue([{ walletId: cadAccount.id, source: SOURCE, currency: 'CAD' }]);
  const find = vi.fn().mockResolvedValue([cadAccount]);
  return {
    workspaceId: WORKSPACE_ID,
    walletId: null,
    manager: { getRepository: () => ({ find }) },
  } as unknown as ImportContext;
};

describe('the account an import with no chosen account goes to (#1736)', () => {
  it('takes the account the header row is linked to when every row is in its currency', async () => {
    await expect(accountOfImport(linkedToCad(), null, ['CAD', 'CAD'], SOURCE)).resolves.toBe(cadAccount);
  });

  it.each([
    [['CAD', 'EUR']],
    [['CAD', 'ILS']],
  ])('books rows %j with no account rather than put a foreign row into it', async currencies => {
    await expect(accountOfImport(linkedToCad(), null, currencies, SOURCE)).resolves.toBeNull();
  });
});
