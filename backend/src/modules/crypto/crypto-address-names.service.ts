import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { cryptoPayeeKey } from '../../common/utils/crypto-payee-key';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Transaction } from '../../entities/transaction.entity';
import { AuditService } from '../audit/audit.service';
import { ClassificationService } from '../classification/services/classification.service';
import { findPayeeId } from '../payees/payee-resolution';
import { TaxAssignmentService } from '../tax/tax-assignment.service';
import { fileTransfersByPayee } from './crypto-transfer-filing';

/** node-postgres hands back [rows, count] for an UPDATE … RETURNING through TypeORM. */
const updatedIds = (result: unknown[]): string[] =>
  ((Array.isArray(result[0]) ? result[0] : result) as Array<{ id: string }>).map(row => row.id);

/** What naming an address answers: the payee its transfers now belong to. */
export type CryptoAddressNamed = { payeeId: string; name: string };

/**
 * Names the counterparty address of a synced transfer. The name is a payee,
 * keyed by the network and the whole address, so a look-alike address never
 * shares it; every transfer with that address follows, except one whose payee
 * someone picked by hand or by a rule, and is filed by the payee's category.
 */
@Injectable()
export class CryptoAddressNamesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly classification: ClassificationService,
    private readonly tax: TaxAssignmentService,
  ) {}

  async name(
    workspaceId: string,
    userId: string,
    transactionId: string,
    rawName: string,
  ): Promise<CryptoAddressNamed> {
    const name = rawName.trim();
    if (!name) {
      throw new BadRequestException(appError('PAYEE_NAME_REQUIRED'));
    }
    const named = await this.dataSource.transaction(async manager => {
      // Two namings with one new name at once would each make the payee.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `crypto-address-name:${workspaceId}:${name.toLowerCase()}`,
      ]);
      const row = await manager.getRepository(Transaction).findOne({
        where: { id: transactionId, workspaceId },
        select: {
          id: true,
          cryptoWalletId: true,
          counterpartyAccount: true,
          counterpartyBank: true,
        },
      });
      const payeeKey = row ? cryptoPayeeKey(row) : null;
      if (!payeeKey) {
        throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
      }
      const before = await findPayeeId(manager, workspaceId, payeeKey);
      const payeeId = await this.payeeNamed(manager, workspaceId, payeeKey, before, name);
      await manager.query(
        `INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)
         ON CONFLICT (workspace_id, payee_key) DO UPDATE SET payee_id = EXCLUDED.payee_id`,
        [workspaceId, payeeKey, payeeId],
      );
      // A row written before its key existed (an older backup) gets the key now.
      await manager.query(
        `UPDATE transactions SET payee_key = $2
          WHERE workspace_id = $1 AND payee_key IS NULL AND crypto_wallet_id IS NOT NULL
            AND counterparty_account = $3 AND counterparty_bank = $4`,
        [workspaceId, payeeKey, row?.counterpartyAccount, row?.counterpartyBank],
      );
      const moved: unknown[] = await manager.query(
        `UPDATE transactions SET payee_id = $3
          WHERE workspace_id = $1 AND payee_key = $2 AND payee_source IS NULL
          RETURNING id`,
        [workspaceId, payeeKey, payeeId],
      );
      const [{ name: saved }] = await manager.query('SELECT name FROM payees WHERE id = $1', [
        payeeId,
      ]);
      return { payeeId, name: saved as string, before, ids: updatedIds(moved) };
    });
    // After the commit: the tax assessment reads on a connection of its own.
    await fileTransfersByPayee(
      this.dataSource.manager,
      { classification: this.classification, tax: this.tax },
      workspaceId,
      named.ids,
    );
    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.PAYEE,
      entityId: named.payeeId,
      action: AuditAction.UPDATE,
      diff: {
        before: { payeeId: named.before },
        after: { payeeId: named.payeeId, name: named.name },
      },
    });
    return { payeeId: named.payeeId, name: named.name };
  }

  /**
   * The payee of that name when the workspace has one (two addresses of one
   * exchange can share it); else the address's own payee renamed, when no other
   * address uses it; else a new payee.
   */
  private async payeeNamed(
    manager: EntityManager,
    workspaceId: string,
    payeeKey: string,
    current: string | null,
    name: string,
  ): Promise<string> {
    const [taken] = await manager.query(
      'SELECT id FROM payees WHERE workspace_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1',
      [workspaceId, name],
    );
    if (taken) {
      return taken.id;
    }
    if (current) {
      const [shared] = await manager.query(
        `SELECT 1 FROM payee_aliases WHERE workspace_id = $1 AND payee_id = $2
           AND payee_key LIKE 'crypto:%' AND payee_key <> $3
         UNION ALL
         SELECT 1 FROM transactions WHERE workspace_id = $1 AND payee_id = $2
           AND payee_key IS DISTINCT FROM $3
         LIMIT 1`,
        [workspaceId, current, payeeKey],
      );
      if (!shared) {
        await manager.query('UPDATE payees SET name = $3 WHERE workspace_id = $1 AND id = $2', [
          workspaceId,
          current,
          name,
        ]);
        return current;
      }
    }
    const [created] = await manager.query(
      'INSERT INTO payees (workspace_id, name) VALUES ($1, $2) RETURNING id',
      [workspaceId, name],
    );
    return created.id;
  }
}
