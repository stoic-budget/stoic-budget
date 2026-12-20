import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { Category, CategoryType } from '../../entities/category.entity';
import type { Wallet } from '../../entities/wallet.entity';
import { ensurePrivateCategory } from '../categories/private-category';

type Change = { ownerMemberId?: string | null; keepPrivate?: boolean | null };

/**
 * What `keepPrivate` is after this create or edit; `undefined` when it is not
 * touched. Hiding a person's new rows is theirs alone to decide: turning it
 * on or off needs the account's owner, and turning it on needs an owner at
 * all. Handing the account to someone else (or to the household) clears it,
 * which only ever hides more, so it needs no permission of its own.
 */
export function nextKeepPrivate(
  wallet: Pick<Wallet, 'ownerMemberId' | 'keepPrivate'> | null,
  change: Change,
  viewerMemberId: string | null,
): boolean | undefined {
  const owner =
    change.ownerMemberId !== undefined ? change.ownerMemberId : (wallet?.ownerMemberId ?? null);
  const handedOver = wallet !== null && owner !== wallet.ownerMemberId;
  const current = wallet?.keepPrivate ?? false;
  const wanted = change.keepPrivate ?? undefined;
  const refuse = () => new BadRequestException(appError('WALLET_PRIVATE_NOT_OWNER'));

  if (wanted === undefined) {
    return current && (handedOver || owner === null) ? false : undefined;
  }
  if (wanted) {
    // The form sends the whole account: a member saving an unrelated field of
    // an account that is already private is not turning anything on.
    if (current && !handedOver) return undefined;
    if (owner === null || owner !== viewerMemberId) throw refuse();
    return true;
  }
  if (!current) return undefined;
  if (!handedOver && owner !== viewerMemberId) throw refuse();
  return false;
}

/**
 * Both `Private` categories (money out and money in), made when the setting is
 * turned on, so a row born hidden only ever looks one up and never has to
 * create it inside an import's own transaction.
 */
export async function ensurePrivateCategories(
  manager: EntityManager,
  workspaceId: string,
): Promise<void> {
  const categories = manager.getRepository(Category);
  await ensurePrivateCategory(categories, workspaceId, CategoryType.EXPENSE);
  await ensurePrivateCategory(categories, workspaceId, CategoryType.INCOME);
}
