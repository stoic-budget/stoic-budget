import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { ConnectCryptoWalletBody } from '../../contracts';
import { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { isExtendedKey } from './bitcoin-xpub';
import {
  BITCOIN_CHAIN_ID,
  CHAINS,
  chainIdForAddress,
  familyForAddress,
  normalizeAddress,
} from './crypto.constants';
import type { CryptoFirstSyncQueue } from './crypto-first-sync.queue';
import type { CryptoSyncService } from './crypto-sync.service';
import { ownAddressesOf } from './own-addresses';

/** Extended keys one workspace may connect: each one costs the explorer hundreds of calls. */
export const EXTENDED_KEY_LIMIT = 3;

const logger = new Logger('CryptoConnect');
const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  const fields = error as { code?: string; driverError?: { code?: string } };
  return (fields?.driverError?.code ?? fields?.code) === UNIQUE_VIOLATION;
}

/**
 * A single address and an extended key that derives it would be two wallets
 * holding the same coins, and every balance would count them twice. The window is
 * the one `ownAddressesOf` uses. Refused in both directions, and a workspace may
 * hold only so many keys.
 */
async function assertAllowed(
  walletRepo: Repository<CryptoWallet>,
  workspaceId: string,
  chainId: number,
  address: string,
): Promise<void> {
  if (chainId !== BITCOIN_CHAIN_ID) return;
  const bitcoinWallets = await walletRepo.find({
    where: { workspaceId, chainId },
    select: { id: true, address: true, chainId: true },
  });
  if (isExtendedKey(address)) {
    const keys = bitcoinWallets.filter(wallet => wallet.address && isExtendedKey(wallet.address));
    if (keys.length >= EXTENDED_KEY_LIMIT) {
      throw new BadRequestException(appError('CRYPTO_EXTENDED_KEY_LIMIT'));
    }
    const covered = new Set(ownAddressesOf({ address, chainId }));
    if (bitcoinWallets.some(wallet => wallet.address && covered.has(wallet.address))) {
      throw new ConflictException(appError('CRYPTO_ADDRESS_OVERLAPS_WALLET'));
    }
    return;
  }
  const insideAKey = bitcoinWallets.some(wallet => ownAddressesOf(wallet).includes(address));
  if (insideAKey) {
    throw new ConflictException(appError('CRYPTO_ADDRESS_OVERLAPS_WALLET'));
  }
}

/** Saves one wallet per requested network; an address already connected there is skipped. */
export async function createWallets(
  walletRepo: Repository<CryptoWallet>,
  workspaceId: string,
  userId: string,
  dto: ConnectCryptoWalletBody,
): Promise<CryptoWallet[]> {
  const family = familyForAddress(dto.address);
  const defaultChainId = chainIdForAddress(dto.address);
  const chainIds = [...new Set(dto.chainIds ?? [dto.chainId ?? defaultChainId])];
  // An address of one family on another family's chain would sync nothing, or
  // another address's history if the formats ever collided.
  if (!family || chainIds.some(id => id === null || CHAINS[id]?.family !== family)) {
    throw new BadRequestException(appError('CRYPTO_ADDRESS_NETWORK_MISMATCH'));
  }

  const created: CryptoWallet[] = [];
  for (const chainId of chainIds as number[]) {
    const address = normalizeAddress(dto.address, chainId);
    if (await walletRepo.findOne({ where: { workspaceId, chainId, address } })) {
      continue;
    }
    await assertAllowed(walletRepo, workspaceId, chainId, address);
    try {
      created.push(
        await walletRepo.save(
          walletRepo.create({
            workspaceId,
            address,
            chainId,
            label: dto.label ?? null,
            connectedByUserId: userId,
          }),
        ),
      );
    } catch (error) {
      // Two connects of one address raced past the check above; the loser is the
      // same "already connected" as if it had come second.
      if (!isUniqueViolation(error)) throw error;
    }
  }
  if (created.length === 0) {
    throw new ConflictException(appError('CRYPTO_ADDRESS_ALREADY_CONNECTED'));
  }
  return created;
}

/**
 * A freshly connected wallet with no history looks broken, so it is read now:
 * every chain at once, since each has its own provider. A key is read in the
 * background instead (hundreds of explorer calls), through the queue, or in this
 * process when the queue is unreachable. Neither ever fails the connection the
 * user just made.
 */
export async function startFirstSync(
  deps: { syncService: CryptoSyncService; queue?: CryptoFirstSyncQueue },
  created: CryptoWallet[],
): Promise<void> {
  const readNow = (wallet: CryptoWallet) => deps.syncService.syncWallet(wallet);
  // In-process because the queue did not take the job: under the wallet's lease, so a
  // job that is queued late cannot start a second read beside it.
  const readInProcess = (wallet: CryptoWallet) =>
    deps.queue ? deps.queue.syncUnderLease(wallet.id, () => readNow(wallet)) : readNow(wallet);
  const inBackground = created.filter(wallet => wallet.address && isExtendedKey(wallet.address));
  const now = created.filter(wallet => !inBackground.includes(wallet));

  for (const wallet of inBackground) {
    const queued = await deps.queue?.enqueue({
      workspaceId: wallet.workspaceId,
      walletId: wallet.id,
    });
    if (!queued) {
      // syncWallet already records the failure on the wallet; this only keeps it from escaping.
      void readInProcess(wallet).catch(error =>
        logger.warn(`First sync of wallet ${wallet.id} failed: ${String(error)}`),
      );
    }
  }
  await Promise.all(now.map(wallet => readNow(wallet).catch(() => undefined)));
}
