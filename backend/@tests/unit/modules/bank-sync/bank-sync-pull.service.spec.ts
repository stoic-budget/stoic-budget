import { IntegrationStatus } from '../../../../src/entities';
import { IntelligentDeduplicationService } from '../../../../src/modules/parsing/services/intelligent-deduplication.service';
import { BankSyncPullService } from '../../../../src/modules/bank-sync/bank-sync-pull.service';
import { BankSyncService } from '../../../../src/modules/bank-sync/bank-sync.service';
import { BankSyncDedupeService } from '../../../../src/modules/bank-sync/bank-sync-dedupe.service';
import { BankSyncPendingService } from '../../../../src/modules/bank-sync/bank-sync-pending.service';
import { BankSyncAuthError } from '../../../../src/modules/bank-sync/bank-sync-provider.interface';
import { deletePromotingCopies } from '../../../../src/modules/transactions/helpers/promote-copies';
import {
  accountConfig,
  fakeStore,
  fakeTokenProvider,
  importConfigStub,
  remoteAccount,
  remoteRow,
  user,
  workspaceId,
} from './support';

// Removed rows go through this, so copies of them count again; it runs its own transaction.
vi.mock('../../../../src/modules/transactions/helpers/promote-copies', () => ({
  deletePromotingCopies: vi.fn(),
}));

const connectionConfig = (overrides: Record<string, unknown> = {}) => ({
  provider: 'simplefin',
  label: 'Bridge',
  autoSync: true,
  links: [],
  accounts: [accountConfig()],
  lastSyncAt: null,
  lastError: null,
  pendingLink: null,
  ...overrides,
});

/**
 * A stored transaction exactly as Postgres returns one: `date` comes back as a
 * string and `decimal` as a string. Using real Dates and numbers here would
 * make the tolerant pass look fine in tests and throw in production.
 */
const storedRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'tx-1',
  transactionDate: '2026-09-20',
  counterpartyName: 'Coffee Co',
  paymentPurpose: 'card',
  debit: '4.50',
  credit: null,
  currency: 'USD',
  documentNumber: 'ACT-1:TRN-1',
  ...overrides,
});

interface Harness {
  pull: BankSyncPullService;
  store: ReturnType<typeof fakeStore>;
  provider: ReturnType<typeof fakeTokenProvider>;
  statements: { create: ReturnType<typeof vi.fn> };
  imported: () => string[];
  /** What the pull wrote to stored rows inside its database transaction. */
  writes: { update: ReturnType<typeof vi.fn>; find: ReturnType<typeof vi.fn> };
  reassess: ReturnType<typeof vi.fn>;
  emit: ReturnType<typeof vi.fn>;
}

function harness(options: {
  config?: Record<string, unknown>;
  accounts?: Parameters<typeof fakeTokenProvider>[0];
  knownIds?: string[];
  existingRows?: Array<Record<string, unknown>>;
  /** The workspace's stored pending rows. */
  pendingRows?: Array<Record<string, unknown>>;
  /** A booked row already holding the fingerprint a posted row would take. */
  fingerprintTaken?: boolean;
  claim?: () => never;
}): Harness {
  const store = fakeStore([
    {
      id: 'c1',
      provider: 'simplefin',
      status: IntegrationStatus.CONNECTED,
      workspaceId,
      config: options.config ?? connectionConfig(),
    },
  ]);
  const provider = fakeTokenProvider(options.accounts);
  if (options.claim) provider.fetchAccounts = vi.fn(options.claim) as never;

  const writes = {
    update: vi.fn(async () => ({ affected: 1 })),
    getRepository: vi.fn(() => ({})),
    // Postgres answers a list: no rows booked from text messages here.
    query: vi.fn(async (sql: string) => (sql.startsWith('WITH sent') ? [[], 0] : [])),
    find: vi.fn(async (_entity: unknown, { where }: { where: { isPending?: boolean; fingerprint: { value: string[] } } }) =>
      // The rows to remove that are still pending once locked.
      where.isPending === true
        ? (options.pendingRows ?? [])
        : options.fingerprintTaken
        ? [{ id: 'tx-uploaded', fingerprint: where.fingerprint.value[0], documentNumber: null }]
        : [],
    ),
  };
  const transactionRepository = {
    findOne: vi.fn(async () => null),
    manager: { transaction: vi.fn(async (work: (manager: unknown) => unknown) => work(writes)) },
    find: vi.fn(async (query: { where: Record<string, unknown> }) => {
      if (query.where.isPending === true) {
        return options.pendingRows ?? [];
      }
      if ('documentNumber' in query.where) {
        return (options.knownIds ?? []).map(documentNumber => ({ documentNumber }));
      }
      return options.existingRows ?? [];
    }),
  };

  const connections = new BankSyncService(
    store.integrationRepository as never,
    store.settingsRepository as never,
    transactionRepository as never,
    { findOne: vi.fn(async () => ({ id: 'wallet-1' })) } as never,
    [provider] as never,
  );

  const statements = { create: vi.fn(async () => ({ id: 'stmt-1' })) };
  const deduplication = new IntelligentDeduplicationService(importConfigStub);
  const reassess = vi.fn(async () => 0);
  const emit = vi.fn();
  const pull = new BankSyncPullService(
    store.integrationRepository as never,
    connections,
    statements as never,
    new BankSyncDedupeService(transactionRepository as never, deduplication, importConfigStub),
    new BankSyncPendingService(
      transactionRepository as never,
      deduplication,
      { reassess } as never,
      { flagRepeats: vi.fn(async () => 0) } as never,
      { emit } as never,
    ),
  );

  return {
    pull,
    store,
    provider,
    statements,
    writes,
    reassess,
    emit,
    imported: () =>
      statements.create.mock.calls.flatMap(call => {
        const file = call[2] as { buffer: Buffer };
        return [...file.buffer.toString('utf8').matchAll(/<FITID>([^\n<]+)/g)].map(m => m[1]);
      }),
  };
}

describe('BankSyncPullService', () => {
  // The rows are posted in September 2026; a first pull reaches back 90 days.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('imports each enabled account once, pending rows marked, skipping rows already known by id', async () => {
    const h = harness({
      accounts: [
        remoteAccount({
          transactions: [
            remoteRow({ id: 'TRN-1' }),
            remoteRow({ id: 'TRN-2', posted: new Date('2026-09-21T00:00:00Z'), amount: -9 }),
            // Pending rows lapse after two weeks, so this one is from yesterday.
            remoteRow({ id: 'TRN-3', pending: true, posted: new Date(Date.now() - 86_400_000) }),
          ],
        }),
      ],
      knownIds: ['ACT-1:TRN-1'],
    });

    const result = await h.pull.sync(user, workspaceId, 'c1');

    expect(h.statements.create).toHaveBeenCalledTimes(1);
    expect(h.imported()).toEqual(['ACT-1:TRN-2', 'ACT-1:TRN-3']);
    const ofx = (h.statements.create.mock.calls[0][2] as { buffer: Buffer }).buffer.toString();
    expect(ofx.match(/<BANKSYNC\.PENDING>Y/g)).toHaveLength(1);
    expect(ofx.split('<STMTTRN>')[2]).toContain('<BANKSYNC.PENDING>Y');
    expect(result).toMatchObject({ imported: 2, statements: 1 });
    expect(result.accounts[0]).toMatchObject({ id: 'ACT-1', imported: 2, skipped: 1 });
  });

  it('keeps a transaction id already seen on another account: ids are unique per account only', async () => {
    const h = harness({
      accounts: [remoteAccount({ transactions: [remoteRow({ id: 'TRN-1' })] })],
      knownIds: ['ACT-OTHER:TRN-1'],
    });
    await h.pull.sync(user, workspaceId, 'c1');
    expect(h.imported()).toEqual(['ACT-1:TRN-1']);
  });

  it('asks 90 days back the first time and a week before the last pull afterwards', async () => {
    const first = harness({ accounts: [remoteAccount()] });
    await first.pull.sync(user, workspaceId, 'c1');
    const firstSince = first.provider.fetchAccounts.mock.calls[0][1]?.since as Date;
    const firstAge = Date.now() - firstSince.getTime();
    expect(Math.round(firstAge / 86_400_000)).toBe(90);

    const later = harness({
      config: connectionConfig({
        accounts: [accountConfig({ lastSyncAt: '2026-09-30T00:00:00.000Z' })],
      }),
      accounts: [remoteAccount()],
    });
    await later.pull.sync(user, workspaceId, 'c1');
    expect(
      (later.provider.fetchAccounts.mock.calls[0][1]?.since as Date).toISOString(),
    ).toBe('2026-09-23T00:00:00.000Z');
  });

  it('honours the floor a feed switch left, then clears it', async () => {
    const h = harness({
      config: connectionConfig({
        accounts: [
          accountConfig({ walletId: 'wallet-1', syncFrom: '2026-09-29T00:00:00.000Z' }),
        ],
      }),
      accounts: [
        remoteAccount({
          transactions: [
            // The new provider replays history the wallet already holds.
            remoteRow({ id: 'B-OLD', posted: new Date('2026-09-10T00:00:00Z') }),
            remoteRow({ id: 'B-NEW', posted: new Date('2026-09-30T00:00:00Z'), amount: -12 }),
          ],
        }),
      ],
    });

    await h.pull.sync(user, workspaceId, 'c1');

    expect((h.provider.fetchAccounts.mock.calls[0][1]?.since as Date).toISOString()).toBe(
      '2026-09-29T00:00:00.000Z',
    );
    expect(h.imported()).toEqual(['ACT-1:B-NEW']);
    const account = (h.store.configOf('c1') as unknown as { accounts: Array<Record<string, unknown>> })
      .accounts[0];
    expect(account.syncFrom).toBeNull();
  });

  it('writes no statement when nothing is new and never pulls a disabled account', async () => {
    const nothingNew = harness({
      accounts: [remoteAccount({ transactions: [remoteRow({ id: 'TRN-1' })] })],
      knownIds: ['ACT-1:TRN-1'],
    });
    await nothingNew.pull.sync(user, workspaceId, 'c1');
    expect(nothingNew.statements.create).not.toHaveBeenCalled();

    const disabled = harness({
      config: connectionConfig({ accounts: [accountConfig({ enabled: false })] }),
    });
    const result = await disabled.pull.sync(user, workspaceId, 'c1');
    expect(disabled.provider.fetchAccounts).not.toHaveBeenCalled();
    expect(result.accounts).toEqual([]);
  });

  it('keeps what the user changed while the provider was answering', async () => {
    const h = harness({ accounts: [remoteAccount()] });
    const row = h.store.rows.get('c1') as NonNullable<ReturnType<typeof h.store.rows.get>>;
    h.provider.fetchAccounts = vi.fn(async () => {
      row.config = connectionConfig({
        label: 'Renamed',
        accounts: [accountConfig({ walletId: 'wallet-2', enabled: false })],
      });
      return [remoteAccount()];
    }) as never;

    await h.pull.sync(user, workspaceId, 'c1');

    expect(row.config).toMatchObject({
      label: 'Renamed',
      accounts: [{ walletId: 'wallet-2', enabled: false, health: 'never_synced' }],
    });
  });

  it.each([
    ['succeeds', async () => [remoteAccount()]],
    [
      'is rejected',
      async () => {
        throw new BankSyncAuthError('revoked');
      },
    ],
  ])('does not bring a disconnected connection back when the pull %s', async (_name, answer) => {
    const h = harness({ accounts: [remoteAccount()] });
    const row = h.store.rows.get('c1') as NonNullable<ReturnType<typeof h.store.rows.get>>;
    const disconnected = connectionConfig({ accounts: [] });
    h.provider.fetchAccounts = vi.fn(async () => {
      row.status = IntegrationStatus.DISCONNECTED;
      row.config = disconnected;
      return answer();
    }) as never;

    await h.pull.sync(user, workspaceId, 'c1').catch(() => undefined);

    expect(h.store.settingsRepository.save).not.toHaveBeenCalled();
    expect(h.store.rows.get('c1')?.status).toBe(IntegrationStatus.DISCONNECTED);
    expect(h.store.rows.get('c1')?.config).toBe(disconnected);
  });

  it('flips the connection to needs-reauth when the credential is rejected', async () => {
    const h = harness({
      claim: (() => {
        throw new BankSyncAuthError();
      }) as never,
    });
    await expect(h.pull.sync(user, workspaceId, 'c1')).rejects.toBeInstanceOf(BankSyncAuthError);
    expect(h.store.rows.get('c1')?.status).toBe(IntegrationStatus.NEEDS_REAUTH);
  });
});

describe('BankSyncPullService tolerant dedupe', () => {
  // The rows are posted in September 2026; a first pull reaches back 90 days.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('does not import the same purchase again when a new provider numbers it differently', async () => {
    // The case every switch-provider flow gets wrong: same amount and merchant,
    // a different provider id, and a date one day off because the two providers
    // disagree about when it posted.
    const h = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [
        remoteAccount({
          transactions: [remoteRow({ id: 'B-1', posted: new Date('2026-09-21T00:00:00Z') })],
        }),
      ],
      existingRows: [storedRow()],
    });

    const result = await h.pull.sync(user, workspaceId, 'c1');

    expect(h.statements.create).not.toHaveBeenCalled();
    expect(result.accounts[0]).toMatchObject({ imported: 0, skipped: 1 });
  });

  it('still imports a row that only looks similar', async () => {
    const h = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [
        remoteAccount({
          transactions: [
            remoteRow({
              id: 'B-2',
              posted: new Date('2026-09-21T00:00:00Z'),
              amount: -98.4,
              payee: 'Hardware Store',
              description: 'Hardware Store',
              memo: 'card',
            }),
          ],
        }),
      ],
      existingRows: [storedRow()],
    });
    await h.pull.sync(user, workspaceId, 'c1');
    expect(h.imported()).toEqual(['ACT-1:B-2']);
  });

  it('lets one stored row account for only one incoming row', async () => {
    // Two genuine coffees on the same day must not both vanish against one stored row.
    const h = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [
        remoteAccount({
          transactions: [remoteRow({ id: 'B-3' }), remoteRow({ id: 'B-4' })],
        }),
      ],
      existingRows: [storedRow()],
    });
    await h.pull.sync(user, workspaceId, 'c1');
    expect(h.imported()).toEqual(['ACT-1:B-4']);
  });

  it('imports a repeat purchase from the same feed', async () => {
    // A daily fare: same payee and price, the next day, under its own provider
    // id, while yesterday's row is still in the answer under its own.
    const h = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [
        remoteAccount({
          transactions: [
            remoteRow(),
            remoteRow({ id: 'TRN-2', posted: new Date('2026-09-21T00:00:00Z') }),
          ],
        }),
      ],
      knownIds: ['ACT-1:TRN-1'],
      existingRows: [storedRow()],
    });

    const result = await h.pull.sync(user, workspaceId, 'c1');

    expect(h.imported()).toEqual(['ACT-1:TRN-2']);
    expect(result.accounts[0]).toMatchObject({ imported: 1, skipped: 1 });
  });

  it('still drops a row its own feed renumbered', async () => {
    // The stored id is gone from the answer and a look-alike came in its place:
    // the same purchase under a new number.
    const h = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [remoteAccount({ transactions: [remoteRow({ id: 'TRN-9' })] })],
      existingRows: [storedRow()],
    });
    await h.pull.sync(user, workspaceId, 'c1');
    expect(h.statements.create).not.toHaveBeenCalled();
  });

  it('keeps the tolerant pass off when the account feeds no wallet', async () => {
    // Without a wallet there is nothing to scope the comparison to, and matching
    // across the workspace would drop honest look-alikes from other accounts.
    const h = harness({
      accounts: [
        remoteAccount({
          transactions: [remoteRow({ id: 'B-5', posted: new Date('2026-09-21T00:00:00Z') })],
        }),
      ],
      existingRows: [storedRow()],
    });
    await h.pull.sync(user, workspaceId, 'c1');
    expect(h.imported()).toEqual(['ACT-1:B-5']);
  });
});

describe('BankSyncPullService health', () => {
  it('calls an account stale when the provider stopped moving its balance date', async () => {
    const h = harness({
      accounts: [
        remoteAccount({ balanceDate: new Date(Date.now() - 30 * 86_400_000), transactions: [] }),
      ],
    });
    const result = await h.pull.sync(user, workspaceId, 'c1');
    expect(result.accounts[0].health).toBe('stale');
  });

  it('calls it stale when the provider stops returning the account at all', async () => {
    const h = harness({ accounts: [remoteAccount({ id: 'ACT-SOMETHING-ELSE' })] });
    const result = await h.pull.sync(user, workspaceId, 'c1');
    expect(result.accounts[0]).toMatchObject({ health: 'stale', error: 'not returned by provider' });
  });

  it('waits for a second pull before calling a balance gap incomplete', async () => {
    // A one-off gap is usually a pending row the provider counts in the balance
    // but will not list. A gap still there next time is a row that never came.
    const config = connectionConfig({
      accounts: [
        accountConfig({ balance: 100, balanceDate: '2026-09-20T00:00:00.000Z' }),
      ],
    });
    const h = harness({
      config,
      accounts: [remoteAccount({ balance: 95, balanceDate: new Date(), transactions: [] })],
    });

    const first = await h.pull.sync(user, workspaceId, 'c1');
    expect(first.accounts[0].health).toBe('ok');
    const afterFirst = (
      h.store.configOf('c1') as unknown as { accounts: Array<Record<string, unknown>> }
    ).accounts[0];
    expect(afterFirst.balanceDrift).toBe(-5);
    expect(afterFirst.driftSince).not.toBeNull();

    const second = harness({
      config: h.store.configOf('c1') as unknown as Record<string, unknown>,
      accounts: [remoteAccount({ balance: 90, balanceDate: new Date(), transactions: [] })],
    });
    const result = await second.pull.sync(user, workspaceId, 'c1');
    expect(result.accounts[0].health).toBe('incomplete');
  });
});

describe('BankSyncPullService statement period', () => {
  const DAY = 86_400_000;
  const periodOf = (h: Harness, call = 0) => {
    const file = h.statements.create.mock.calls[call][2] as { buffer: Buffer };
    const text = file.buffer.toString('utf8');
    return { from: text.match(/<DTSTART>(\d{8})/)?.[1], to: text.match(/<DTEND>(\d{8})/)?.[1] };
  };
  const storedAccount = (h: Harness) =>
    (h.store.configOf('c1') as unknown as { accounts: Array<Record<string, unknown>> }).accounts[0];
  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('stands for every day asked since the last statement, quiet pulls included', async () => {
    at('2026-09-10T12:00:00Z');
    const quiet = harness({
      config: connectionConfig({
        accounts: [accountConfig({ walletId: 'wallet-1', lastSyncAt: '2026-09-01T12:00:00.000Z' })],
      }),
      accounts: [remoteAccount({ transactions: [] })],
    });
    await quiet.pull.sync(user, workspaceId, 'c1');
    expect(quiet.statements.create).not.toHaveBeenCalled();
    expect(storedAccount(quiet).askedFrom).toEqual({
      walletId: 'wallet-1',
      from: '2026-08-25T12:00:00.000Z',
    });

    at('2026-09-20T12:00:00Z');
    const busy = harness({
      config: quiet.store.configOf('c1') as unknown as Record<string, unknown>,
      accounts: [
        remoteAccount({ transactions: [remoteRow({ posted: new Date('2026-09-19T00:00:00Z') })] }),
      ],
    });
    await busy.pull.sync(user, workspaceId, 'c1');
    // From the quiet pull's first asked day, not the row's date nor this pull's own floor.
    expect(periodOf(busy)).toEqual({ from: '20260825', to: '20260920' });
    expect(storedAccount(busy).askedFrom).toBeNull();
  });

  it('starts over when the feed now lands in another wallet or has just been switched', async () => {
    at('2026-09-20T12:00:00Z');
    const asked = { walletId: 'wallet-1', from: '2026-08-25T12:00:00.000Z' };
    const row = remoteRow({ posted: new Date('2026-09-19T00:00:00Z') });
    const moved = harness({
      config: connectionConfig({
        accounts: [
          accountConfig({ walletId: 'wallet-2', lastSyncAt: '2026-09-10T12:00:00.000Z', askedFrom: asked }),
        ],
      }),
      accounts: [remoteAccount({ transactions: [row] })],
    });
    await moved.pull.sync(user, workspaceId, 'c1');
    expect(periodOf(moved).from).toBe('20260903');

    const switched = harness({
      config: connectionConfig({
        accounts: [
          accountConfig({ walletId: 'wallet-1', syncFrom: '2026-09-15T00:00:00.000Z', askedFrom: asked }),
        ],
      }),
      accounts: [remoteAccount({ transactions: [row] })],
    });
    await switched.pull.sync(user, workspaceId, 'c1');
    expect(periodOf(switched).from).toBe('20260915');
  });

  it('stands for no more history than a provider keeps, however far back it asked', async () => {
    at('2026-09-20T12:00:00Z');
    const h = harness({
      config: connectionConfig({
        accounts: [accountConfig({ walletId: 'wallet-1', lastSyncAt: '2026-01-10T12:00:00.000Z' })],
      }),
      accounts: [
        remoteAccount({ transactions: [remoteRow({ posted: new Date('2026-09-19T00:00:00Z') })] }),
      ],
    });
    await h.pull.sync(user, workspaceId, 'c1');
    expect(periodOf(h).from).toBe(
      new Date(Date.parse('2026-09-20T12:00:00Z') - 90 * DAY).toISOString().slice(0, 10).replace(/-/g, ''),
    );
  });
});

describe('BankSyncPullService pending rows', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const recent = new Date(Date.now() - 2 * DAY);
  const recentDay = recent.toISOString().slice(0, 10);
  /** A pending row as the pull stored it, with what the user did to it since. */
  const pendingRow = (overrides: Record<string, unknown> = {}) =>
    storedRow({
      id: 'tx-pending',
      documentNumber: 'ACT-1:AUTH-1',
      transactionDate: recentDay,
      counterpartyName: 'ACME Store - Wireless Buds',
      debit: '15.00',
      amount: '15.00',
      isPending: true,
      categoryId: 'cat-gadgets',
      comments: 'Gift for member one',
      statement: { accountNumber: 'ACT-1' },
      ...overrides,
    });
  const booked = (overrides: Partial<Parameters<typeof remoteRow>[0]> = {}) =>
    remoteRow({
      id: 'AUTH-1',
      posted: recent,
      amount: -15,
      payee: 'ACME Store - Wireless Buds',
      description: 'ACME STORE',
      ...overrides,
    });
  const postWrite = (h: Harness) =>
    h.writes.update.mock.calls.find(
      ([, , values]) => (values as { isPending?: boolean }).isPending === false,
    );

  it('turns the pending row into its booked version by the provider id, and imports nothing', async () => {
    const h = harness({
      accounts: [remoteAccount({ transactions: [booked()] })],
      pendingRows: [pendingRow()],
    });

    const result = await h.pull.sync(user, workspaceId, 'c1');

    expect(h.statements.create).not.toHaveBeenCalled();
    expect(result.accounts[0]).toMatchObject({ imported: 0 });
    const [, where, values] = postWrite(h) ?? [];
    expect(where).toEqual({ id: 'tx-pending', workspaceId, isPending: true });
    expect(values).toMatchObject({
      isPending: false,
      documentNumber: 'ACT-1:AUTH-1',
      amount: 15,
      debit: 15,
      credit: null,
      transactionDate: recentDay,
    });
    expect(h.emit).toHaveBeenCalledWith('transactions.posted', {
      workspaceId,
      transactionIds: ['tx-pending'],
    });
    expect(h.reassess).toHaveBeenCalledWith(workspaceId, { ids: ['tx-pending'] });
  });

  it('keeps every edit made on the pending row: posting writes only what the bank says', async () => {
    const h = harness({
      accounts: [remoteAccount({ transactions: [booked()] })],
      pendingRows: [pendingRow()],
    });

    await h.pull.sync(user, workspaceId, 'c1');

    const [, , values] = postWrite(h) ?? [];
    expect(Object.keys(values as object).sort()).toEqual(
      [
        'amount',
        'credit',
        'debit',
        'documentNumber',
        'fingerprint',
        'isPending',
        'transactionDate',
        'transactionType',
      ].sort(),
    );
  });

  it('finds the pending row by resemblance when the bank booked it under a new id', async () => {
    const h = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [remoteAccount({ transactions: [booked({ id: 'BOOKED-9' })] })],
      pendingRows: [pendingRow()],
    });

    await h.pull.sync(user, workspaceId, 'c1');

    expect(h.statements.create).not.toHaveBeenCalled();
    expect(postWrite(h)?.[2]).toMatchObject({ documentNumber: 'ACT-1:BOOKED-9' });
  });

  it('sends the row back to Review when the booked amount differs from the held one', async () => {
    const h = harness({
      accounts: [remoteAccount({ transactions: [booked({ amount: -17.5 })] })],
      pendingRows: [pendingRow({ isVerified: true })],
    });

    await h.pull.sync(user, workspaceId, 'c1');

    expect(postWrite(h)?.[2]).toMatchObject({ amount: 17.5, isVerified: false });
  });

  it('flags the booked row a duplicate when a statement upload already brought it', async () => {
    const h = harness({
      accounts: [remoteAccount({ transactions: [booked()] })],
      pendingRows: [pendingRow()],
      fingerprintTaken: true,
    });

    await h.pull.sync(user, workspaceId, 'c1');

    expect(postWrite(h)?.[2]).toMatchObject({ isDuplicate: true, duplicateOfId: 'tx-uploaded' });
  });

  it('takes the latest amount of a row still pending, without importing it again', async () => {
    const h = harness({
      accounts: [remoteAccount({ transactions: [booked({ pending: true, amount: -20 })] })],
      pendingRows: [pendingRow()],
    });

    await h.pull.sync(user, workspaceId, 'c1');

    expect(h.statements.create).not.toHaveBeenCalled();
    expect(h.writes.update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'tx-pending', workspaceId, isPending: true },
      expect.objectContaining({ amount: 20, debit: 20 }),
    );
    expect(postWrite(h)).toBeUndefined();
    expect(h.emit).not.toHaveBeenCalled();
  });

  it('removes a pending row that never booked in two weeks, and only pending rows', async () => {
    const lapsed = new Date(Date.now() - 20 * DAY).toISOString().slice(0, 10);
    const h = harness({
      accounts: [remoteAccount({ transactions: [] })],
      pendingRows: [pendingRow({ transactionDate: lapsed })],
    });

    await h.pull.sync(user, workspaceId, 'c1');

    expect(h.writes.find).toHaveBeenCalledWith(expect.anything(), {
      select: { id: true },
      where: { id: expect.objectContaining({ _value: ['tx-pending'] }), workspaceId, isPending: true },
    });
    expect(deletePromotingCopies).toHaveBeenCalledWith(expect.anything(), workspaceId, [
      'tx-pending',
    ]);
  });

  it('leaves pending rows of another account of the same connection alone', async () => {
    const h = harness({
      accounts: [remoteAccount({ transactions: [booked()] })],
      pendingRows: [pendingRow({ documentNumber: 'ACT-OTHER:AUTH-1' })],
    });

    await h.pull.sync(user, workspaceId, 'c1');

    expect(postWrite(h)).toBeUndefined();
    expect(h.imported()).toEqual(['ACT-1:AUTH-1']);
  });

  it("books the hold the wallet's previous feed left in place when the new feed books it (#1920)", async () => {
    // The wallet was switched from feed ACT-OLD to ACT-1 while ACT-OLD held this
    // purchase as pending; the new feed reports it booked, under its own id.
    const hold = pendingRow({ documentNumber: 'ACT-OLD:AUTH-1', walletId: 'wallet-1' });
    const h = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [remoteAccount({ transactions: [booked({ id: 'NEW-7' })] })],
      pendingRows: [hold],
      existingRows: [hold],
    });

    const result = await h.pull.sync(user, workspaceId, 'c1');

    expect(h.imported()).toEqual([]);
    expect(result.accounts[0]).toMatchObject({ imported: 0 });
    const [, where, values] = postWrite(h) ?? [];
    expect(where).toEqual({ id: 'tx-pending', workspaceId, isPending: true });
    expect(values).toMatchObject({ isPending: false, documentNumber: 'ACT-1:NEW-7', amount: 15 });
  });

  it("does not let the previous feed's booked fare, replayed, take its next fare's hold (#1920)", async () => {
    // Old feed: a fare booked the day before, an identical one still pending today.
    const dayBefore = new Date(recent.getTime() - DAY);
    const fare = { counterpartyName: 'ACME Transit', debit: '2.90', amount: '2.90', walletId: 'wallet-1' };
    const bookedFare = storedRow({
      ...fare,
      id: 'tx-fare-old',
      documentNumber: 'ACT-OLD:FARE-1',
      transactionDate: dayBefore.toISOString().slice(0, 10),
      isPending: false,
    });
    const hold = pendingRow({ ...fare, documentNumber: 'ACT-OLD:FARE-2' });
    const listedFare = (id: string, posted: Date) =>
      booked({ id, posted, amount: -2.9, payee: 'ACME Transit', description: 'ACME TRANSIT' });
    const sync = (transactions: ReturnType<typeof booked>[]) =>
      harness({
        config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
        accounts: [remoteAccount({ transactions })],
        pendingRows: [hold],
        existingRows: [bookedFare, hold],
      });

    // The new feed replays the fare of the day before; today's is still pending there.
    const replay = sync([listedFare('NEW-9', dayBefore)]);
    await replay.pull.sync(user, workspaceId, 'c1');
    expect(postWrite(replay)).toBeUndefined();

    // Both listed as booked: the replay stays the old fare's, today's books the hold.
    const both = sync([listedFare('NEW-9', dayBefore), listedFare('NEW-10', recent)]);
    await both.pull.sync(user, workspaceId, 'c1');
    const [, where, values] = postWrite(both) ?? [];
    expect(where).toEqual({ id: 'tx-pending', workspaceId, isPending: true });
    expect(values).toMatchObject({ documentNumber: 'ACT-1:NEW-10' });
  });

  it('imports the booked row when the old hold is another purchase, and no second hold (#1920)', async () => {
    // The old hold is 40, the booked row 15: another purchase, left as it is.
    const hold = pendingRow({
      documentNumber: 'ACT-OLD:AUTH-1',
      walletId: 'wallet-1',
      debit: '40.00',
      amount: '40.00',
    });
    const booking = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [remoteAccount({ transactions: [booked({ id: 'NEW-7' })] })],
      pendingRows: [hold],
      existingRows: [hold],
    });
    await booking.pull.sync(user, workspaceId, 'c1');
    expect(booking.imported()).toEqual(['ACT-1:NEW-7']);
    expect(postWrite(booking)).toBeUndefined();

    // A hold the previous feed left, which the new feed still lists as pending:
    // dedupe lets the old hold stand for it rather than import a second one.
    const same = pendingRow({ documentNumber: 'ACT-OLD:AUTH-1', walletId: 'wallet-1' });
    const holding = harness({
      config: connectionConfig({ accounts: [accountConfig({ walletId: 'wallet-1' })] }),
      accounts: [remoteAccount({ transactions: [booked({ id: 'NEW-7', pending: true })] })],
      pendingRows: [same],
      existingRows: [same],
    });
    await holding.pull.sync(user, workspaceId, 'c1');
    expect(holding.imported()).toEqual([]);
  });
});
