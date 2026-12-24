import { base58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { ConflictException } from '@nestjs/common';
import { HDKey } from '@scure/bip32';
import { deriveAddresses } from '../../../../src/modules/crypto/bitcoin-xpub';
import { BITCOIN_CHAIN_ID } from '../../../../src/modules/crypto/crypto.constants';
import { CryptoController } from '../../../../src/modules/crypto/crypto.controller';
import { CryptoService } from '../../../../src/modules/crypto/crypto.service';
import { EXTENDED_KEY_LIMIT } from '../../../../src/modules/crypto/crypto-connect';
import {
  CryptoFirstSyncQueue,
  ENQUEUE_TIMEOUT_MS,
} from '../../../../src/modules/crypto/crypto-first-sync.queue';
import { CryptoFirstSyncProcessor } from '../../../../src/modules/crypto/crypto-first-sync.processor';
import { OWN_ADDRESS_WINDOW } from '../../../../src/modules/crypto/own-addresses';

const ZPUB =
  'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const check = base58check(sha256);
const reversion = (key: string, version: number) => {
  const payload = check.decode(key);
  new DataView(payload.buffer, payload.byteOffset).setUint32(0, version);
  return check.encode(payload);
};
const XPUB = reversion(ZPUB, 0x0488b21e);
const YPUB = reversion(ZPUB, 0x049d7cb2);
/** A fourth, different, valid key: the first child of the test account. */
const CHILD_ZPUB = HDKey.fromExtendedKey(ZPUB, { public: 0x04b24746, private: 0x7fffffff }).deriveChild(0)
  .publicExtendedKey;
const WORKSPACE = 'ws-1';
const freeLease = { run: async (_key: string, _opts: unknown, work: () => Promise<unknown>) => work() };
const heldLease = { run: async () => null };
const fakeQueue = (enqueued: boolean) => ({
  enqueue: vi.fn(async () => enqueued),
  syncUnderLease: vi.fn(async (_id: string, work: () => Promise<unknown>) => work()),
});
const EVM = '0x1111111111111111111111111111111111111111';
const derived = (index: number) => deriveAddresses(ZPUB, { chain: 0, from: index, count: 1 })[0];

function build(options: { queue?: ReturnType<typeof fakeQueue> | null; syncWallet?: () => Promise<unknown> } = {}) {
  const stored: Record<string, unknown>[] = [];
  const walletRepo = {
    findOne: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
      stored.find(row => row.chainId === where.chainId && row.address === where.address) ?? null,
    ),
    create: vi.fn((row: Record<string, unknown>) => row),
    save: vi.fn(async (row: Record<string, unknown>) => {
      const saved = { id: `w-${stored.length + 1}`, createdAt: new Date(), ...row };
      stored.push(saved);
      return saved;
    }),
    find: vi.fn(async () => stored),
  };
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'addSelect', 'where', 'andWhere', 'groupBy']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.getRawMany = vi.fn(async () => []);
  const syncService = { syncWallet: vi.fn(options.syncWallet ?? (async () => ({ imported: 0, skipped: 0 }))) };
  const queue = options.queue === undefined ? fakeQueue(true) : options.queue;
  const service = new CryptoService(
    walletRepo as never,
    { createQueryBuilder: vi.fn(() => builder), count: vi.fn(async () => 0) } as never,
    syncService as never,
    {} as never,
    {} as never,
    { createEvent: vi.fn().mockResolvedValue({}), createBatchEvents: vi.fn() } as never,
    {} as never,
    { writePortfolioSnapshot: vi.fn() } as never,
    {} as never,
    (queue ?? undefined) as never,
  );
  return { service, stored, walletRepo, syncService, queue };
}

const codeOf = (error: unknown) => (error as { response?: { code?: string } }).response?.code;

describe('connecting never counts one address twice', () => {
  it('refuses a key when one of its first addresses is already a single wallet', async () => {
    const { service, stored } = build();
    await service.connect(WORKSPACE, 'u-1', { address: derived(5) });

    const error = await service.connect(WORKSPACE, 'u-1', { address: ZPUB }).catch(e => e);

    expect(codeOf(error)).toBe('CRYPTO_ADDRESS_OVERLAPS_WALLET');
    expect(stored).toHaveLength(1);
  });

  it('refuses a single address that a connected key derives', async () => {
    const { service, stored } = build();
    await service.connect(WORKSPACE, 'u-1', { address: ZPUB });

    const error = await service.connect(WORKSPACE, 'u-1', { address: derived(199) }).catch(e => e);

    expect(codeOf(error)).toBe('CRYPTO_ADDRESS_OVERLAPS_WALLET');
    expect(stored).toHaveLength(1);
  });

  it('lets an address past the window, and a stranger, be connected next to the key', async () => {
    const { service, stored } = build();
    await service.connect(WORKSPACE, 'u-1', { address: ZPUB });

    await service.connect(WORKSPACE, 'u-1', { address: derived(OWN_ADDRESS_WINDOW) });
    await service.connect(WORKSPACE, 'u-1', { address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' });

    expect(stored).toHaveLength(3);
  });
});

describe('extended keys per workspace', () => {
  it(`stops at ${EXTENDED_KEY_LIMIT} keys and still takes ordinary addresses`, async () => {
    const { service, stored } = build();
    for (const key of [ZPUB, XPUB, YPUB]) {
      await service.connect(WORKSPACE, 'u-1', { address: key });
    }

    const error = await service.connect(WORKSPACE, 'u-1', { address: CHILD_ZPUB }).catch(e => e);
    expect(codeOf(error)).toBe('CRYPTO_EXTENDED_KEY_LIMIT');
    expect(stored).toHaveLength(3);

    await service.connect(WORKSPACE, 'u-1', { address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq' });
    expect(stored).toHaveLength(4);
  });
});

describe('two connects of one key at once', () => {
  it('answers the loser with already connected, not a server error', async () => {
    const { service, walletRepo } = build();
    walletRepo.save.mockRejectedValueOnce(
      Object.assign(new Error('duplicate key value'), { driverError: { code: '23505' } }),
    );

    const error = await service.connect(WORKSPACE, 'u-1', { address: ZPUB }).catch(e => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect(codeOf(error)).toBe('CRYPTO_ADDRESS_ALREADY_CONNECTED');
  });

  it('lets any other save failure through', async () => {
    const { service, walletRepo } = build();
    walletRepo.save.mockRejectedValueOnce(new Error('connection lost'));

    await expect(service.connect(WORKSPACE, 'u-1', { address: ZPUB })).rejects.toThrow('connection lost');
  });
});

describe('the first sync of a key runs in the background', () => {
  it('queues it and returns without reading', async () => {
    const { service, syncService, queue } = build();

    const views = await service.connect(WORKSPACE, 'u-1', { address: ZPUB });

    expect(views).toHaveLength(1);
    expect(queue?.enqueue).toHaveBeenCalledWith({ workspaceId: WORKSPACE, walletId: 'w-1' });
    expect(syncService.syncWallet).not.toHaveBeenCalled();
  });

  it('returns before the in-process read finishes when the queue is not there', async () => {
    let finish: () => void = () => undefined;
    const { service, syncService } = build({
      queue: null,
      syncWallet: () => new Promise(resolve => (finish = () => resolve({}))),
    });

    await service.connect(WORKSPACE, 'u-1', { address: ZPUB });

    expect(syncService.syncWallet).toHaveBeenCalledTimes(1);
    finish();
  });

  it('reads in-process when Redis refused the job, and a failure there is only logged', async () => {
    const { service, syncService } = build({
      queue: fakeQueue(false),
      syncWallet: async () => {
        throw new Error('explorer down');
      },
    });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);

    await service.connect(WORKSPACE, 'u-1', { address: ZPUB });
    await new Promise(resolve => setTimeout(resolve, 10));
    process.off('unhandledRejection', unhandled);

    expect(syncService.syncWallet).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('keeps an ordinary address read before the answer', async () => {
    let done = false;
    const { service, queue } = build({
      syncWallet: async () => {
        await new Promise(resolve => setTimeout(resolve, 5));
        done = true;
        return {};
      },
    });

    await service.connect(WORKSPACE, 'u-1', { address: EVM, chainId: 1 });

    expect(done).toBe(true);
    expect(queue?.enqueue).not.toHaveBeenCalled();
  });
});

describe('CryptoFirstSyncProcessor', () => {
  const job = { data: { workspaceId: WORKSPACE, walletId: 'w-1' } } as never;

  it('reads the wallet of the job, scoped to its workspace', async () => {
    const wallet = { id: 'w-1', workspaceId: WORKSPACE, address: ZPUB, chainId: BITCOIN_CHAIN_ID };
    const repo = { findOne: vi.fn(async () => wallet) };
    const sync = { syncWallet: vi.fn(async () => ({})) };

    await new CryptoFirstSyncProcessor(repo as never, sync as never, freeLease as never).process(job);

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'w-1', workspaceId: WORKSPACE } });
    expect(sync.syncWallet).toHaveBeenCalledWith(wallet);
  });

  it('does nothing for a wallet removed meanwhile, and passes a failed read on to the queue', async () => {
    const sync = { syncWallet: vi.fn(async () => { throw new Error('rate limited'); }) };

    await new CryptoFirstSyncProcessor({ findOne: vi.fn(async () => null) } as never, sync as never, freeLease as never).process(job);
    expect(sync.syncWallet).not.toHaveBeenCalled();

    await expect(
      new CryptoFirstSyncProcessor({ findOne: vi.fn(async () => ({ id: 'w-1' })) } as never, sync as never, freeLease as never).process(job),
    ).rejects.toThrow('rate limited');
  });
});

describe('POST /crypto/wallets', () => {
  it('has its own throttle of 6 a minute, like the manual sync', () => {
    const handler = CryptoController.prototype.connect;

    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(6);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60000);
  });
});

describe('Redis not answering', () => {
  afterEach(() => vi.useRealTimers());

  const neverAnswers = () =>
    new CryptoFirstSyncQueue({ add: vi.fn(() => new Promise(() => undefined)) } as never, freeLease as never);

  it('does not hold the connect request: the read falls back in-process, once', async () => {
    vi.useFakeTimers();
    const { service, syncService } = build({ queue: neverAnswers() as never });

    const connected = service.connect(WORKSPACE, 'u-1', { address: ZPUB });
    await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS + 10);
    const views = await connected;
    await vi.advanceTimersByTimeAsync(60_000);

    expect(views).toHaveLength(1);
    expect(syncService.syncWallet).toHaveBeenCalledTimes(1);
  });

  it('answers false after the timeout, and true when Redis takes the job', async () => {
    vi.useFakeTimers();
    const pending = neverAnswers().enqueue({ workspaceId: WORKSPACE, walletId: 'w-1' });
    await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS);
    expect(await pending).toBe(false);

    const ok = new CryptoFirstSyncQueue({ add: vi.fn(async () => ({})) } as never, freeLease as never);
    expect(await ok.enqueue({ workspaceId: WORKSPACE, walletId: 'w-1' })).toBe(true);
  });

  it('skips a wallet already read when the late job turns up', async () => {
    const repo = { findOne: vi.fn(async () => ({ id: 'w-1', lastSyncedAt: new Date() })) };
    const sync = { syncWallet: vi.fn() };

    await new CryptoFirstSyncProcessor(repo as never, sync as never, freeLease as never).process({
      data: { workspaceId: WORKSPACE, walletId: 'w-1' },
    } as never);

    expect(sync.syncWallet).not.toHaveBeenCalled();
  });

  it('takes a job that is queued late back out, and reads once', async () => {
    vi.useFakeTimers();
    let accept: (job: unknown) => void = () => undefined;
    const remove = vi.fn(async () => undefined);
    const slow = new CryptoFirstSyncQueue(
      { add: vi.fn(() => new Promise(resolve => (accept = resolve))) } as never,
      freeLease as never,
    );
    const { service, syncService } = build({
      queue: slow as never,
      syncWallet: () => new Promise(() => undefined),
    });

    const connected = service.connect(WORKSPACE, 'u-1', { address: ZPUB });
    await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS + 10);
    await connected;
    accept({ remove });
    await vi.advanceTimersByTimeAsync(10);

    expect(remove).toHaveBeenCalledTimes(1);
    expect(syncService.syncWallet).toHaveBeenCalledTimes(1);
  });

  it('leaves a job that is already running to the lease, and says nothing of the failed removal', async () => {
    vi.useFakeTimers();
    let accept: (job: unknown) => void = () => undefined;
    const slow = new CryptoFirstSyncQueue(
      { add: vi.fn(() => new Promise(resolve => (accept = resolve))) } as never,
      freeLease as never,
    );
    const pending = slow.enqueue({ workspaceId: WORKSPACE, walletId: 'w-1' });
    await vi.advanceTimersByTimeAsync(ENQUEUE_TIMEOUT_MS);
    await pending;
    accept({ remove: vi.fn(async () => Promise.reject(new Error('job is locked'))) });
    await vi.advanceTimersByTimeAsync(10);
    // reaching here without an unhandled rejection is the assertion
    expect(true).toBe(true);
  });

  it('does not remove a job that was queued in time', async () => {
    const remove = vi.fn(async () => undefined);
    const queue = new CryptoFirstSyncQueue(
      { add: vi.fn(async () => ({ remove })) } as never,
      freeLease as never,
    );

    expect(await queue.enqueue({ workspaceId: WORKSPACE, walletId: 'w-1' })).toBe(true);
    expect(remove).not.toHaveBeenCalled();
  });

  it('the processor reads nothing while the in-process read holds the wallet lease', async () => {
    const repo = { findOne: vi.fn(async () => ({ id: 'w-1', lastSyncedAt: null })) };
    const sync = { syncWallet: vi.fn() };

    await new CryptoFirstSyncProcessor(repo as never, sync as never, heldLease as never).process({
      data: { workspaceId: WORKSPACE, walletId: 'w-1' },
    } as never);

    expect(sync.syncWallet).not.toHaveBeenCalled();
  });
});
