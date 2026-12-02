import { WalletStatementsService } from '@/modules/wallets/wallet-statements.service';

const mismatchWarning =
  'The statement is in USD, but its account is in EUR: its rows stay in USD. Move it to an account in USD, or check the currency the file states';

/** A statement in USD, once read into a EUR account, with the warning that said so. */
const setup = (statementWallet: string | null) => {
  const updates: Array<[unknown, unknown, unknown]> = [];
  const manager = {
    query: vi.fn(async () => []),
    update: vi.fn(async (entity: unknown, where: unknown, values: unknown) => {
      updates.push([entity, where, values]);
    }),
  };
  const statement = {
    id: 'stmt-1',
    currency: 'USD',
    walletId: statementWallet,
    parsingDetails: { warnings: ['Row 3 has no date', mismatchWarning] },
  };
  const repository = {
    find: vi.fn(async () => [statement]),
    findOne: vi.fn(async () => statement),
    manager: { transaction: async (work: (m: unknown) => unknown) => work(manager) },
  };
  const wallets = {
    findOne: vi.fn(async (id: string) => ({ id, currency: 'USD', ownerMemberId: null })),
  };
  const service = new WalletStatementsService(repository as never, wallets as never);
  const warningsWritten = () =>
    updates
      .map(([, , values]) => (values as { parsingDetails?: { warnings?: string[] } }).parsingDetails)
      .filter(Boolean)
      .map(details => details?.warnings);
  return { service, warningsWritten };
};

describe('the currency warning when a statement changes account (#675)', () => {
  it('goes once the statement moves into an account in its own currency', async () => {
    const { service, warningsWritten } = setup('wallet-eur');
    await service.attach('wallet-usd', 'ws-1', ['stmt-1']);
    expect(warningsWritten()).toEqual([['Row 3 has no date']]);
  });

  it('goes when the statement leaves its account', async () => {
    const { service, warningsWritten } = setup('wallet-eur');
    await service.detach('wallet-eur', 'ws-1', 'stmt-1');
    expect(warningsWritten()).toEqual([['Row 3 has no date']]);
  });
});
