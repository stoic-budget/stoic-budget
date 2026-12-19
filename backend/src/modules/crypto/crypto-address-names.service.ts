import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { cryptoPayeeKey } from '../../common/utils/crypto-payee-key';
import { payeeKeyOf } from '../../common/utils/payee-key.util';
import { canReadPrivate } from '../../common/utils/transaction-privacy.util';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Transaction } from '../../entities/transaction.entity';
import { AuditService } from '../audit/audit.service';
import { ClassificationService } from '../classification/services/classification.service';
import { keepRowsUnticked, rowsTheRuleWouldTick } from '../payees/payee-flow-rule';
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
 *
 * A name that is a payee whose rule counts its transfers ("Count all transfers
 * with this address") does not carry the rule onto the address unasked: when
 * its transfers would start counting, the naming is refused with their number
 * until `countTransfers` says to count them, or to join and leave them unticked.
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
    viewerMemberId: string | null,
    transactionId: string,
    rawName: string,
    countTransfers?: boolean | null,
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
          isPrivate: true,
          ownerMemberId: true,
        },
      });
      // Another member's private transfer reads as missing, as on every edit.
      const payeeKey = row && canReadPrivate(row, viewerMemberId) ? cryptoPayeeKey(row) : null;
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
      const ids = updatedIds(moved);
      const wouldTick =
        before === payeeId ? [] : await rowsTheRuleWouldTick(manager, workspaceId, payeeId, ids);
      if (wouldTick.length > 0 && countTransfers == null) {
        throw new ConflictException(
          appError('CRYPTO_ADDRESS_STARTS_COUNTING', { count: wouldTick.length }),
        );
      }
      if (wouldTick.length > 0 && countTransfers === false) {
        await keepRowsUnticked(manager, workspaceId, ids);
      }
      const [{ name: saved }] = await manager.query('SELECT name FROM payees WHERE id = $1', [
        payeeId,
      ]);
      const choice = wouldTick.length > 0 ? { countTransfers, transfers: wouldTick.length } : {};
      return { payeeId, name: saved as string, before, ids, choice };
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
        after: { payeeId: named.payeeId, name: named.name, ...named.choice },
      },
    });
    return { payeeId: named.payeeId, name: named.name };
  }

  /**
   * The payee of that name when the workspace has one (two addresses of one
   * exchange can share it); else the address's own payee renamed, when nothing
   * else uses it; else a new payee. An alias the address's own rows were keyed
   * by before (their shortened form or purpose) is not something else; a bank
   * descriptor, another address, a subscription, a habit or a rule is.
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
      const shared = await this.usedElsewhere(manager, workspaceId, payeeKey, current);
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

  private async usedElsewhere(
    manager: EntityManager,
    workspaceId: string,
    payeeKey: string,
    payeeId: string,
  ): Promise<boolean> {
    // Other rows, or a subscription, a habit or a rule that names the payee.
    const [otherRow] = await manager.query(
      `SELECT 1 FROM transactions WHERE workspace_id = $1 AND payee_id = $2
         AND payee_key IS DISTINCT FROM $3
       UNION ALL SELECT 1 FROM subscription_payees WHERE payee_id = $2
       UNION ALL SELECT 1 FROM habit_payees WHERE payee_id = $2
       UNION ALL SELECT 1 FROM categorization_rules WHERE workspace_id = $1
         AND (conditions::text LIKE '%' || $4::text || '%' OR result::text LIKE '%' || $4::text || '%')
       LIMIT 1`,
      [workspaceId, payeeId, payeeKey, payeeId],
    );
    if (otherRow) {
      return true;
    }
    const aliases: Array<{ payee_key: string }> = await manager.query(
      'SELECT payee_key FROM payee_aliases WHERE workspace_id = $1 AND payee_id = $2 AND payee_key <> $3',
      [workspaceId, payeeId, payeeKey],
    );
    const own: Array<{ counterparty_name: string | null; payment_purpose: string | null }> =
      await manager.query(
        `SELECT DISTINCT counterparty_name, payment_purpose FROM transactions
          WHERE workspace_id = $1 AND payee_key = $2`,
        [workspaceId, payeeKey],
      );
    const oldKeys = new Set(
      own.map(row =>
        payeeKeyOf({
          counterpartyName: row.counterparty_name,
          paymentPurpose: row.payment_purpose,
        }),
      ),
    );
    return aliases.some(alias => !oldKeys.has(alias.payee_key));
  }
}
