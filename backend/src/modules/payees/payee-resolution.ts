import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { isCryptoPayeeKey } from '../../common/utils/crypto-payee-key';
import { type PayeeKeyInput, payeeKeyOf, payeeNameOf } from '../../common/utils/payee-key.util';
import { localDay, toDay } from '../../contracts/money/day';
import { Payee } from '../../entities/payee.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { truncatedTwinId } from './payee-truncation';

/**
 * The payee a descriptor belongs to in this workspace, creating it (named
 * after the descriptor) the first time the descriptor is seen. `null` when the
 * descriptor names nobody ("Invoice 4711", a bare reference number), and for
 * a crypto address nobody has named yet.
 *
 * Runs on whatever manager the caller writes with, so a payee created for an
 * import lands in the import's transaction and goes away if it rolls back.
 */
export async function resolvePayeeId(
  manager: EntityManager,
  workspaceId: string,
  descriptor: PayeeKeyInput,
  /**
   * `createNew: false` only finds a payee that already exists: a hidden row must not put its name on the Payees page.
   * `ownPayee`: a name a person just split off ("This name is somebody else") gets a payee of its
   * own, never a cut-off twin, which could be the payee it left or another they never chose.
   */
  options: { createNew?: boolean; ownPayee?: boolean } = {},
): Promise<string | null> {
  const payeeKey = payeeKeyOf(descriptor);
  if (!payeeKey) {
    return null;
  }

  const existing = await findPayeeId(manager, workspaceId, payeeKey);
  if (existing || isCryptoPayeeKey(payeeKey)) {
    // An address has a payee only once the user names it: a payee for every
    // address would bury the Payees page in dust and spam senders.
    return existing;
  }
  if (options.createNew === false) {
    return null;
  }

  // A bank that cuts names short ("MAMTA KUM" for "MAMTA KUMARI DAS") still
  // means the one payee already known under the full or the shorter name.
  const twin = options.ownPayee ? null : await truncatedTwinId(manager, workspaceId, payeeKey);
  if (twin) {
    await manager.query(
      `INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [workspaceId, payeeKey, twin],
    );
    // The fuller spelling names it from now on, unless someone renamed it.
    await manager.query(
      `UPDATE payees SET name = $3
       WHERE id = $1 AND workspace_id = $2
         AND length(replace(name, ' ', '')) < length(replace($3, ' ', ''))
         AND replace(lower($3), ' ', '') LIKE replace(lower(name), ' ', '') || '%'`,
      [twin, workspaceId, payeeNameOf(descriptor) ?? payeeKey],
    );
    return (await findPayeeId(manager, workspaceId, payeeKey)) ?? twin;
  }

  const [created] = await manager.query(
    'INSERT INTO payees (workspace_id, name) VALUES ($1, $2) RETURNING id',
    [workspaceId, payeeNameOf(descriptor) ?? payeeKey],
  );
  const claimed = await manager.query(
    `INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING RETURNING payee_id`,
    [workspaceId, payeeKey, created.id],
  );
  if (claimed.length) {
    return created.id;
  }

  // Another writer created this payee between the lookup and the insert.
  await manager.query('DELETE FROM payees WHERE id = $1', [created.id]);
  return findPayeeId(manager, workspaceId, payeeKey);
}

export async function findPayeeId(
  manager: EntityManager,
  workspaceId: string,
  payeeKey: string,
): Promise<string | null> {
  const [alias] = await manager.query(
    'SELECT payee_id FROM payee_aliases WHERE workspace_id = $1 AND payee_key = $2',
    [workspaceId, payeeKey],
  );
  return alias?.payee_id ?? null;
}

/** The workspace's payee of that name, whatever its case, made when there is none. */
export async function findOrCreatePayeeByName(
  manager: EntityManager,
  workspaceId: string,
  raw: string,
): Promise<Payee> {
  const name = raw.trim();
  if (!name) {
    throw new BadRequestException(appError('PAYEE_NAME_REQUIRED'));
  }
  const payees = manager.getRepository(Payee);
  const existing = await payees
    .createQueryBuilder('payee')
    .where('payee.workspaceId = :workspaceId', { workspaceId })
    .andWhere('LOWER(payee.name) = LOWER(:name)', { name })
    .getOne();
  return existing ?? payees.save(payees.create({ workspaceId, name }));
}

/** What changing a row's payee by hand writes: the payee and, when it decides one, the category. */
export type PayeeChange = Partial<
  Pick<Transaction, 'payeeId' | 'payeeSource' | 'categoryId' | 'categorySource' | 'categoryReason'>
>;

/** The day of a `date` column read raw: node-pg hands it over as local midnight. */
export const columnDay = (value: Date | string): string =>
  typeof value === 'string' ? toDay(value) : localDay(value);
