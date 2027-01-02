import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, type Repository } from 'typeorm';
import { resolveUploadsDir } from '../../common/utils/uploads.util';
import { Integration, IntegrationStatus, User } from '../../entities';
import { StatementsService } from '../statements/statements.service';
import type { BankSyncAccountSetting, BankSyncHealth } from './bank-sync.config';
import { linksOf } from './bank-sync.config';
import { BankSyncService } from './bank-sync.service';
import { BankSyncDedupeService } from './bank-sync-dedupe.service';
import { askedSince, healthOf, recordDrift, sinceOf } from './bank-sync-health';
import { buildOfxStatement, ofxFileName } from './bank-sync-ofx.util';
import { BankSyncPendingService } from './bank-sync-pending.service';
import {
  type BankSyncAccount,
  BankSyncAuthError,
  BankSyncTemporaryError,
  type BankSyncTransaction,
} from './bank-sync-provider.interface';
import { feedKeys, savePull } from './bank-sync-pull-save';

export interface BankSyncAccountResult {
  id: string;
  imported: number;
  /** Rows the provider sent that we already had. */
  skipped: number;
  statementId: string | null;
  health: BankSyncHealth;
  error?: string;
}

export interface BankSyncResult {
  ok: true;
  imported: number;
  statements: number;
  accounts: BankSyncAccountResult[];
}

/**
 * Pulls one connection and feeds what it finds to statement import, so dedupe,
 * rules, the review inbox and the audit trail are the same path a
 * hand-uploaded statement takes.
 */
@Injectable()
export class BankSyncPullService {
  private readonly logger = new Logger(BankSyncPullService.name);

  constructor(
    @InjectRepository(Integration)
    private readonly integrationRepository: Repository<Integration>,
    private readonly connections: BankSyncService,
    private readonly statementsService: StatementsService,
    private readonly dedupe: BankSyncDedupeService,
    private readonly pending: BankSyncPendingService,
  ) {}

  async sync(user: User, workspaceId: string, connectionId: string): Promise<BankSyncResult> {
    const { integration } = await this.connections.require(workspaceId, connectionId);
    const provider = this.connections.providerOf(integration.provider);
    const config = this.connections.configOf(integration);
    const enabled = config.accounts.filter(account => account.enabled);
    const result: BankSyncResult = { ok: true, imported: 0, statements: 0, accounts: [] };
    if (enabled.length === 0) return result;

    const started = feedKeys(config);
    const now = new Date();
    const since = new Date(Math.min(...enabled.map(account => sinceOf(account, now).getTime())));

    let pulled: BankSyncAccount[];
    try {
      pulled = await this.guard(integration, () =>
        provider.fetchAccounts(
          { secrets: this.connections.secretsOf(integration), links: linksOf(config) },
          { since },
        ),
      );
    } catch (error) {
      config.lastError = this.messageOf(error);
      await savePull(this.connections, workspaceId, connectionId, started, config);
      throw error;
    }

    for (const account of enabled) {
      result.accounts.push(await this.pullAccount(user, workspaceId, account, pulled, now, result));
    }

    config.lastError = result.accounts.find(item => item.error)?.error ?? null;
    await savePull(this.connections, workspaceId, connectionId, started, config, now);
    return result;
  }

  private async pullAccount(
    user: User,
    workspaceId: string,
    account: BankSyncAccountSetting,
    pulled: BankSyncAccount[],
    now: Date,
    totals: BankSyncResult,
  ): Promise<BankSyncAccountResult> {
    const remote = pulled.find(item => item.id === account.id);
    if (!remote) {
      account.health = 'stale';
      account.lastError = 'not returned by provider';
      return {
        id: account.id,
        imported: 0,
        skipped: 0,
        statementId: null,
        health: account.health,
        error: account.lastError,
      };
    }

    const floor = sinceOf(account, now).getTime();
    // Read before this pull moves `lastSyncAt`: the days the statement stands for.
    const since = askedSince(account, new Date(floor), now);
    const candidates = remote.transactions.filter(item => item.posted.getTime() >= floor);
    // Pending rows come in too, shown but counted nowhere; booked versions
    // replace them here, before dedupe could drop a booked row as a pending one.
    const { incoming } = await this.pending.settle(
      workspaceId,
      account,
      candidates,
      remote.currency,
      now,
    );
    const fresh = await this.dedupe.withoutKnownRows(
      workspaceId,
      account,
      incoming,
      remote.currency,
      candidates,
    );
    let statementId: string | null = null;
    let error: string | undefined;
    if (fresh.length > 0) {
      try {
        statementId = await this.importAsStatement(
          user,
          workspaceId,
          remote,
          fresh,
          account.walletId,
          { since, now },
        );
        totals.imported += fresh.length;
        totals.statements += 1;
      } catch (importError) {
        error = this.messageOf(importError);
        this.logger.warn(`Bank sync: account ${account.id} import failed: ${error}`);
      }
    }

    if (!error) {
      // Drift is read against booked rows, as before pending rows were kept: a
      // pending row may never book, so it explains no move of the balance yet.
      const booked = candidates.filter(item => !item.pending);
      const drift = recordDrift(account, remote, booked, now);
      account.lastSyncAt = now.toISOString();
      account.balance = remote.balance;
      account.balanceDate = remote.balanceDate?.toISOString() ?? null;
      account.name = remote.name;
      account.consentExpiresAt = remote.consentExpiresAt?.toISOString() ?? account.consentExpiresAt;
      account.lastError = null;
      account.health = healthOf(account, drift, now);
      // The floor only ever applies to the pull right after a switch.
      account.syncFrom = null;
      account.askedFrom = statementId
        ? null
        : { walletId: account.walletId, from: since.toISOString() };
    } else {
      account.lastError = error;
    }

    return {
      id: account.id,
      imported: error ? 0 : fresh.length,
      skipped: candidates.length - fresh.length,
      statementId,
      health: account.health,
      ...(error ? { error } : {}),
    };
  }

  private async importAsStatement(
    user: User,
    workspaceId: string,
    account: BankSyncAccount,
    transactions: BankSyncTransaction[],
    walletId: string | null,
    asked: { since: Date; now: Date },
  ): Promise<string> {
    const uploadsDir = resolveUploadsDir();
    await fs.promises.mkdir(uploadsDir, { recursive: true });
    const content = Buffer.from(
      buildOfxStatement(account, transactions, asked.now, asked.since),
      'utf8',
    );
    const filePath = path.join(uploadsDir, `${randomUUID()}.ofx`);
    await fs.promises.writeFile(filePath, content);
    const file = {
      fieldname: 'files',
      originalname: ofxFileName(account),
      encoding: '7bit',
      mimetype: 'application/x-ofx',
      size: content.length,
      destination: uploadsDir,
      filename: path.basename(filePath),
      path: filePath,
      buffer: content,
    } as Express.Multer.File;
    try {
      // Marked as a feed's, so the dashboard does not call it a file someone imported.
      const statement = await this.statementsService.create(
        user,
        workspaceId,
        file,
        walletId ?? undefined,
        undefined,
        false,
        false,
        true,
      );
      return statement.id;
    } catch (error) {
      await fs.promises.unlink(filePath).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Translates a provider failure into the right advice. A rejected credential
   * means re-link; a rate limit or a connection the provider is still repairing
   * means wait, and must not tell the user to re-link.
   */
  private async guard<T>(integration: Integration, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof BankSyncAuthError) {
        // Only the status, and not over a disconnect made while the call ran.
        const { id, workspaceId } = integration;
        await this.integrationRepository.update(
          { id, workspaceId, status: Not(IntegrationStatus.DISCONNECTED) },
          { status: IntegrationStatus.NEEDS_REAUTH },
        );
      }
      throw error;
    }
  }

  private messageOf(error: unknown): string {
    if (error instanceof BankSyncTemporaryError) return `${error.message} (temporary)`;
    if (error instanceof Error) return error.message;
    return String(error);
  }
}
