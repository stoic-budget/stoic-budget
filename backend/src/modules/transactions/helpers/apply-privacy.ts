import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import type { UpdateTransactionBody } from '../../../contracts';
import { type Category, CategoryType } from '../../../entities/category.entity';
import { type Transaction, TransactionType } from '../../../entities/transaction.entity';
import { ensurePrivateCategory } from '../../categories/private-category';

/**
 * Moves a row in or out of the workspace's `Private` category.
 *
 * Only the owner of a row may hide it: a row the household shares has nobody
 * to keep a secret from, and a row somebody else owns is not yours to hide.
 *
 * The category really moves rather than being masked when read. A mask would
 * make every total depend on who is asking, and two such totals differ by
 * exactly the hidden amount.
 */
export async function applyPrivacy(
  categories: Repository<Category>,
  transaction: Transaction,
  updateDto: UpdateTransactionBody,
  viewerMemberId: string | null,
): Promise<boolean> {
  if (updateDto.isPrivate === undefined || updateDto.isPrivate === transaction.isPrivate) {
    // Drop the key rather than blank it: `Object.assign` copies an
    // `undefined` value too, and the row would then look changed to the audit
    // — "changed: isPrivate" on an edit that touched nothing of the sort.
    // biome-ignore lint/performance/noDelete: an undefined assignment, which is what the rule suggests, creates the key and marks the row as changed
    delete updateDto.isPrivate;
    return false;
  }

  if (updateDto.isPrivate) {
    if (!transaction.ownerMemberId || transaction.ownerMemberId !== viewerMemberId) {
      throw new BadRequestException(appError('TRANSACTION_PRIVATE_NOT_OWNER'));
    }
    const privateCategory = await ensurePrivateCategory(
      categories,
      transaction.workspaceId,
      transaction.transactionType === TransactionType.INCOME
        ? CategoryType.INCOME
        : CategoryType.EXPENSE,
    );
    transaction.privateCategoryId = transaction.categoryId;
    // Through the DTO, not the entity: `findOne` loaded the `category`
    // relation, and on save a loaded relation wins over the column, so an id
    // assigned here alone would be written back as the old one. The block
    // below already drops the stale object for a DTO-driven change.
    updateDto.categoryId = privateCategory.id;
  } else {
    updateDto.categoryId = transaction.privateCategoryId ?? undefined;
    transaction.privateCategoryId = null;
  }
  return true;
}
