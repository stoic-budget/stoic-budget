import { base58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { HDKey } from '@scure/bip32';
import { BITCOIN_CHAIN_ID, familyForAddress } from '../../../../src/modules/crypto/crypto.constants';
import { CryptoService } from '../../../../src/modules/crypto/crypto.service';
import { CryptoSyncService } from '../../../../src/modules/crypto/crypto-sync.service';
import { deriveAddresses, isValidExtendedKey } from '../../../../src/modules/crypto/bitcoin-xpub';
import { CryptoOwnMovesSubscriber } from '../../../../src/modules/crypto/crypto-own-moves.subscriber';
import {
  OWN_ADDRESS_WINDOW,
  clearOwnAddressCache,
  ownAddressesOf,
} from '../../../../src/modules/crypto/own-addresses';

/** The published BIP-84 account key; the other flavours are the same key re-versioned. */
const ZPUB =
  'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const check = base58check(sha256);
const reversion = (key: string, version: number, mutate?: (p: Uint8Array) => Uint8Array) => {
  const payload = check.decode(key);
  new DataView(payload.buffer, payload.byteOffset).setUint32(0, version);
  return check.encode(mutate ? mutate(payload) : payload);
};
const XPUB = reversion(ZPUB, 0x0488b21e);
const YPUB = reversion(ZPUB, 0x049d7cb2);
const WORKSPACE = 'ws-1';

describe('familyForAddress and extended keys', () => {
  it.each([ZPUB, XPUB, YPUB])('reads %s as a Bitcoin wallet', key => {
    expect(familyForAddress(key)).toBe('bitcoin');
    expect(isValidExtendedKey(key)).toBe(true);
  });

  it('refuses a broken checksum, a wrong length and a key that is not on the curve', () => {
    const flipped = ZPUB.slice(0, -1) + (ZPUB.endsWith('Y') ? 'Z' : 'Y');
    const shorter = reversion(ZPUB, 0x04b24746, payload => payload.subarray(0, 77));
    const offCurve = reversion(ZPUB, 0x04b24746, payload => {
      const copy = payload.slice();
      copy.fill(0xff, 45, 78);
      return copy;
    });

    for (const bad of [flipped, shorter, offCurve]) {
      expect(familyForAddress(bad)).toBeNull();
    }
  });

  it('refuses a key whose version bytes are not its flavour\'s, though the prefix still reads zpub', () => {
    // One step off the zpub version: base58 still spells "zpub", the checksum is valid.
    const offVersion = reversion(ZPUB, 0x04b24747);

    expect(offVersion.startsWith('zpub')).toBe(true);
    expect(isValidExtendedKey(offVersion)).toBe(false);
    expect(familyForAddress(offVersion)).toBeNull();
  });

  it('keeps the 25-byte rule for an ordinary address', () => {
    expect(familyForAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa')).toBe('bitcoin');
    expect(familyForAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb')).toBeNull();
  });
});

function build() {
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
  const syncService = { syncWallet: vi.fn(async () => ({ imported: 0, skipped: 0 })) };
  const auditService = { createEvent: vi.fn().mockResolvedValue({}), createBatchEvents: vi.fn() };
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'addSelect', 'where', 'andWhere', 'groupBy']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.getRawMany = vi.fn(async () => []);
  const service = new CryptoService(
    walletRepo as never,
    { createQueryBuilder: vi.fn(() => builder), count: vi.fn(async () => 0) } as never,
    syncService as never,
    {} as never,
    {} as never,
    auditService as never,
    {} as never,
    { writePortfolioSnapshot: vi.fn() } as never,
  );
  return { service, stored, syncService };
}

describe('CryptoService.connect with an extended key', () => {
  it('connects a zpub on the Bitcoin chain unchanged and syncs it', async () => {
    const { service, stored, syncService } = build();

    await service.connect(WORKSPACE, 'u-1', { address: ZPUB });

    expect(stored).toEqual([expect.objectContaining({ address: ZPUB, chainId: BITCOIN_CHAIN_ID })]);
    expect(syncService.syncWallet).toHaveBeenCalledTimes(1);
  });

  it('refuses it on an EVM chain', async () => {
    const { service, stored } = build();

    await expect(
      service.connect(WORKSPACE, 'u-1', { address: ZPUB, chainId: 1 }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'CRYPTO_ADDRESS_NETWORK_MISMATCH' }) });
    expect(stored).toHaveLength(0);
  });

  it('refuses a corrupted key', async () => {
    const { service } = build();

    await expect(
      service.connect(WORKSPACE, 'u-1', { address: ZPUB.slice(0, -1) + (ZPUB.endsWith('Y') ? 'Z' : 'Y') }),
    ).rejects.toThrow();
  });

  it('keeps two different keys, and refuses the same key twice', async () => {
    const { service, stored } = build();

    await service.connect(WORKSPACE, 'u-1', { address: ZPUB });
    await service.connect(WORKSPACE, 'u-1', { address: XPUB });
    expect(stored).toHaveLength(2);

    await expect(service.connect(WORKSPACE, 'u-1', { address: ZPUB })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CRYPTO_ADDRESS_ALREADY_CONNECTED' }),
    });
    expect(stored).toHaveLength(2);
  });
});

describe('ownAddressesOf cache and fallback', () => {
  beforeEach(() => clearOwnAddressCache());

  it('derives a key once, however often it is asked', () => {
    const spy = vi.spyOn(HDKey.prototype, 'deriveChild');
    const first = ownAddressesOf({ address: ZPUB, chainId: BITCOIN_CHAIN_ID });
    const callsAfterFirst = spy.mock.calls.length;
    const second = ownAddressesOf({ address: ZPUB, chainId: BITCOIN_CHAIN_ID });

    expect(callsAfterFirst).toBeGreaterThan(0);
    expect(spy.mock.calls.length).toBe(callsAfterFirst);
    expect(second).toBe(first);
    expect(first).toHaveLength(2 * OWN_ADDRESS_WINDOW);
    spy.mockRestore();
  });

  it('falls back to the string itself for a key that cannot be derived', () => {
    // Looks like a key (prefix, length) but is no valid one.
    const garbage = `zpub${'1'.repeat(107)}`;

    expect(ownAddressesOf({ address: garbage, chainId: BITCOIN_CHAIN_ID })).toEqual([garbage]);
  });

  it('does not throw out of the subscriber for such a key', () => {
    const garbage = `zpub${'1'.repeat(107)}`;
    const dataSource = { subscribers: [], query: vi.fn(async () => []) };
    const subscriber = new CryptoOwnMovesSubscriber(dataSource as never);

    expect(() =>
      subscriber.afterInsert({
        entity: { id: 'w-1', workspaceId: WORKSPACE, address: garbage, chainId: BITCOIN_CHAIN_ID },
        queryRunner: undefined,
      } as never),
    ).not.toThrow();
  });
});

describe('the sync reads a derived address as the wallet\'s own (#695)', () => {
  const SINGLE = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
  const derived = deriveAddresses(ZPUB, { chain: 0, from: 7, count: 1 })[0];
  const sendToDerived = {
    txid: 'tx-1',
    status: { confirmed: true, block_time: 1_790_598_850 },
    vin: [{ prevout: { scriptpubkey_address: SINGLE, value: 100_000 } }],
    vout: [
      { scriptpubkey_address: derived, value: 60_000 },
      { scriptpubkey_address: SINGLE, value: 39_000 },
    ],
  };

  async function read(workspaceWallets: { address: string; chainId: number }[]) {
    clearOwnAddressCache();
    const service = Object.create(CryptoSyncService.prototype) as Record<string, unknown>;
    service.walletRepo = { find: vi.fn(async () => workspaceWallets) };
    service.bitcoin = {
      getAddress: vi.fn(async () => ({ chain_stats: { funded_txo_sum: 0, spent_txo_sum: 0 } })),
      getTransactions: vi.fn(async () => [sendToDerived]),
    };
    return (
      service as unknown as {
        readBitcoin(wallet: unknown): Promise<{ transfers: { amount: string; counterparty: string }[] }>;
      }
    ).readBitcoin({ address: SINGLE, chainId: BITCOIN_CHAIN_ID, workspaceId: WORKSPACE });
  }

  it('records only the fee of a send to an address derived from another wallet', async () => {
    const { transfers } = await read([
      { address: SINGLE, chainId: BITCOIN_CHAIN_ID },
      { address: ZPUB, chainId: BITCOIN_CHAIN_ID },
    ]);

    expect(transfers).toEqual([expect.objectContaining({ amount: '0.00001', counterparty: derived })]);
  });

  it('still books the whole send when no wallet owns the address', async () => {
    const { transfers } = await read([{ address: SINGLE, chainId: BITCOIN_CHAIN_ID }]);

    expect(transfers).toEqual([expect.objectContaining({ amount: '0.00061', counterparty: derived })]);
  });
});
