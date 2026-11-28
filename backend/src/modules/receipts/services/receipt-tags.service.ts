import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { visibleTags } from '../../../common/utils/tag-privacy.util';
import { Receipt } from '../../../entities/receipt.entity';
import type { Tag } from '../../../entities/tag.entity';
import { rememberHabitPayees } from '../../tags/habit-memory';
import { type TagView, tagView } from '../../tags/tag-view';
import { findVisibleTags } from '../../tags/visible-tags';

const byName = (a: Tag, b: Tag) => a.name.localeCompare(b.name);

/**
 * A receipt's tags, from the workspace's tag vocabulary: the shared tags and
 * the viewer's own private ones. Another member's private tag is not shown
 * and not touched.
 */
@Injectable()
export class ReceiptTagsService {
  constructor(
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
  ) {}

  async getTags(
    receiptId: string,
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<TagView[]> {
    const receipt = await this.loadReceipt(receiptId, workspaceId);
    return visibleTags(receipt.tags, viewerMemberId).sort(byName).map(tagView);
  }

  /**
   * Replaces the tags the viewer can see: the payload is the desired end
   * state, not a delta. Another member's private tags on the receipt stay.
   */
  async setTags(
    receiptId: string,
    workspaceId: string,
    tagIds: readonly string[],
    viewerMemberId: string | null,
  ): Promise<TagView[]> {
    const receipt = await this.loadReceipt(receiptId, workspaceId);
    const uniqueIds = [...new Set(tagIds)];
    const tags = (
      await findVisibleTags(this.receiptRepository.manager, uniqueIds, workspaceId, viewerMemberId)
    ).sort(byName);

    // A bad id, another workspace's tag and another member's private one are
    // refused alike, never dropped silently, so the caller never thinks a tag
    // was applied.
    if (tags.length !== uniqueIds.length) {
      throw new BadRequestException(appError('TRANSACTION_TAGS_NOT_FOUND'));
    }

    // Only the link rows change: saving the receipt would rewrite its columns.
    const current = new Set(visibleTags(receipt.tags, viewerMemberId).map(tag => tag.id));
    const wanted = new Set(uniqueIds);
    await this.receiptRepository
      .createQueryBuilder()
      .relation(Receipt, 'tags')
      .of(receipt.id)
      .addAndRemove(
        uniqueIds.filter(id => !current.has(id)),
        [...current].filter(id => !wanted.has(id)),
      );
    // A habit just put on a receipt of a row remembers the row's payee (tags/habit-memory).
    if (receipt.transactionId) {
      await rememberHabitPayees(
        this.receiptRepository.manager,
        workspaceId,
        viewerMemberId,
        [receipt.transactionId],
        uniqueIds.filter(id => !current.has(id)),
      );
    }
    return tags.map(tagView);
  }

  private async loadReceipt(receiptId: string, workspaceId: string): Promise<Receipt> {
    const receipt = await this.receiptRepository.findOne({
      where: { id: receiptId, workspaceId },
      relations: { tags: true },
    });
    if (!receipt) {
      throw new NotFoundException(appError('RECEIPT_NOT_FOUND'));
    }
    return receipt;
  }
}
