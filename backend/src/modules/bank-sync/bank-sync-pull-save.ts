import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { BankSyncAccountSetting, BankSyncConnectionConfig } from './bank-sync.config';
import type { BankSyncService } from './bank-sync.service';

/** What the user (or a new link) sets: a change during a pull voids that account's result. */
const feedKey = (account: BankSyncAccountSetting): string =>
  JSON.stringify([account.walletId, account.linkId, account.syncFrom, account.lastSyncAt]);

export const feedKeys = (config: BankSyncConnectionConfig): Map<string, string> =>
  new Map(config.accounts.map(account => [account.id, feedKey(account)]));

/**
 * Writes what a pull learned onto the connection as it is now, not as it was
 * when the pull started: account mapping, switches, labels and a disconnect made
 * meanwhile stay, and removed credentials are not put back.
 */
export async function savePull(
  connections: BankSyncService,
  workspaceId: string,
  connectionId: string,
  started: Map<string, string>,
  pulled: BankSyncConnectionConfig,
  syncedAt?: Date,
): Promise<void> {
  let current: Awaited<ReturnType<BankSyncService['require']>>;
  try {
    current = await connections.require(workspaceId, connectionId);
  } catch (error) {
    // Disconnected or deleted while pulling: there is nothing left to update.
    if (error instanceof BadRequestException || error instanceof NotFoundException) return;
    throw error;
  }
  const config = connections.configOf(current.integration);
  config.accounts = config.accounts.map(account => {
    const result = pulled.accounts.find(item => item.id === account.id);
    if (!result || started.get(account.id) !== feedKey(account)) return account;
    return { ...result, enabled: account.enabled };
  });
  config.lastError = pulled.lastError;
  if (syncedAt) {
    config.lastSyncAt = syncedAt.toISOString();
    current.settings.lastSyncAt = syncedAt;
  }
  await connections.saveConfig(current.settings, config);
}
