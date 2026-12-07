import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { visibleTags, withHiddenTags } from '../../../common/utils/tag-privacy.util';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { Transaction } from '../../../entities/transaction.entity';
import { rememberHabitPayees } from '../../tags/habit-memory';
import { type TagView, tagView } from '../../tags/tag-view';
import { findVisibleTags } from '../../tags/visible-tags';

@Injectable()
export class TransactionTagsService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  /**
   * The row's tags the viewer may see. Another member's private row shows
   * none: which tag it carries is what it hides.
   */
  async getTags(
    transactionId: string,
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<TagView[]> {
    const transaction = await this.loadTransaction(transactionId, workspaceId);
    if (!canReadPrivate(transaction, viewerMemberId)) {
      return [];
    }
    return visibleTags(transaction.tags, viewerMemberId).map(tagView);
  }

  /**
   * Replaces the tags the viewer can see — the payload is the desired end
   * state, not a delta. Another member's private tags on the row stay.
   * Another member's private row is not found, as it reads elsewhere: its tags
   * are its owner's to read, and so to write.
   */
  async setTags(
    transactionId: string,
    workspaceId: string,
    tagIds: string[],
    viewerMemberId: string | null,
  ): Promise<TagView[]> {
    const transaction = await this.loadTransaction(transactionId, workspaceId);
    if (!canReadPrivate(transaction, viewerMemberId)) {
      throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    }
    const uniqueIds = [...new Set(tagIds)];
    const tags = await findVisibleTags(
      this.transactionRepository.manager,
      uniqueIds,
      workspaceId,
      viewerMemberId,
    );

    // Anything missing is a bad id, another tenant's tag or another member's
    // private one; all are refused rather than silently dropped, so the caller
    // never thinks a tag was applied.
    if (tags.length !== uniqueIds.length) {
      throw new BadRequestException(appError('TRANSACTION_TAGS_NOT_FOUND'));
    }

    const had = new Set((transaction.tags ?? []).map(tag => tag.id));
    transaction.tags = withHiddenTags(tags, transaction.tags, viewerMemberId);
    await this.transactionRepository.save(transaction);
    // A habit just put on the row remembers its payee (tags/habit-memory).
    await rememberHabitPayees(
      this.transactionRepository.manager,
      workspaceId,
      viewerMemberId,
      [transactionId],
      tags.filter(tag => !had.has(tag.id)).map(tag => tag.id),
    );
    return tags.map(tagView);
  }

  private async loadTransaction(transactionId: string, workspaceId: string): Promise<Transaction> {
    const transaction = await this.transactionRepository.findOne({
      where: { id: transactionId, workspaceId },
      relations: {
        tags: true,
      },
    });

    if (!transaction) {
      throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    }

    return transaction;
  }
}
