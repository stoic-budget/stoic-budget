import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { canSeeTag } from '../../common/utils/tag-privacy.util';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import type { CreateTagBody, UpdateTagBody } from '../../contracts';
import { Folder } from '../../entities/folder.entity';
import { Tag } from '../../entities/tag.entity';
import { type TagView, tagView } from './tag-view';
import { transactionTagPairsSql } from './transaction-tag-pairs.util';
import { assertTagNameFree, visibleTagWhere } from './visible-tags';

export type TagListItemView = TagView & { usageCount: number };

/**
 * The workspace's tag vocabulary, shared by statements, receipts and
 * transactions. Every lookup is by `{ id, workspaceId }` and the viewer: a
 * private tag is its author's alone, and to anybody else it does not exist.
 */
@Injectable()
export class TagsService {
  constructor(
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
  ) {}

  async list(workspaceId: string, viewerMemberId: string | null): Promise<TagView[]> {
    const tags = await this.tagRepository.find({
      where: visibleTagWhere(workspaceId, viewerMemberId),
      order: { name: 'ASC' },
    });
    return tags.map(tagView);
  }

  /** The list with how many statements, receipts and transactions carry each tag. */
  async listWithUsage(
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<TagListItemView[]> {
    const [tags, counts] = await Promise.all([
      this.list(workspaceId, viewerMemberId),
      this.usageCounts(workspaceId, viewerMemberId),
    ]);
    return tags.map(tag => ({ ...tag, usageCount: counts.get(tag.id) ?? 0 }));
  }

  /**
   * Which tags each transaction carries, however it got them (see
   * transactionTagPairsSql): tags the viewer may see, on rows the viewer may
   * read. Which tag another member's private row carries is what it hides.
   * `transactionIds` narrows the answer to those transactions of the workspace.
   */
  async transactionLinks(
    workspaceId: string,
    viewerMemberId: string | null,
    transactionIds?: readonly string[],
  ): Promise<Array<{ transactionId: string; tagId: string }>> {
    const query = this.tagRepository.manager
      .createQueryBuilder()
      .select('p.transaction_id', 'transactionId')
      .addSelect('p.tag_id', 'tagId')
      .from(`(${transactionTagPairsSql()})`, 'p')
      .innerJoin('transactions', 't', 't.id = p.transaction_id')
      .where(readablePrivateSql('t'))
      .andWhere('t.workspace_id = :workspaceId')
      .setParameters({ workspaceId, [PRIVACY_VIEWER_PARAM]: viewerMemberId });
    if (transactionIds) {
      query.andWhere('p.transaction_id = ANY(:transactionIds)', {
        transactionIds: [...transactionIds],
      });
    }
    return query.getRawMany();
  }

  async create(
    body: CreateTagBody,
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<TagView> {
    if (body.isPrivate && !viewerMemberId) {
      // Only a member of the workspace can own a tag.
      throw new BadRequestException(appError('TAG_PRIVATE_NEEDS_MEMBER'));
    }
    const name = this.requireName(body.name);
    await assertTagNameFree(this.tagRepository, workspaceId, viewerMemberId, name);
    const tag = this.tagRepository.create({
      name,
      color: body.color ?? null,
      description: this.cleanDescription(body.description),
      tagDate: body.tagDate ?? null,
      ownerMemberId: body.isPrivate ? viewerMemberId : null,
      workspaceId,
    });
    return tagView(await this.tagRepository.save(tag));
  }

  async update(
    tagId: string,
    body: UpdateTagBody,
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<TagView> {
    const tag = await this.requireTag(tagId, workspaceId, viewerMemberId);
    // null leaves the NOT NULL name as it is; it clears the nullable fields.
    if (body.name != null) {
      const name = this.requireName(body.name);
      await assertTagNameFree(this.tagRepository, workspaceId, viewerMemberId, name, tag);
      tag.name = name;
    }
    if (body.color !== undefined) {
      tag.color = body.color ?? null;
    }
    if (body.description !== undefined) {
      tag.description = this.cleanDescription(body.description);
    }
    if (body.tagDate !== undefined) {
      tag.tagDate = body.tagDate ?? null;
    }
    return tagView(await this.tagRepository.save(tag));
  }

  /** Folders filed under the tag lose it; the link rows go with the tag (ON DELETE CASCADE). */
  async remove(tagId: string, workspaceId: string, viewerMemberId: string | null): Promise<void> {
    const tag = await this.requireTag(tagId, workspaceId, viewerMemberId);
    await this.tagRepository.manager.transaction(async manager => {
      await manager.getRepository(Folder).update({ tagId, workspaceId }, { tagId: null });
      await manager.getRepository(Tag).delete({ id: tag.id, workspaceId });
    });
  }

  private async requireTag(
    tagId: string,
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<Tag> {
    const tag = await this.tagRepository.findOne({ where: { id: tagId, workspaceId } });
    // Another member's private tag is "not found", the same answer as another workspace's.
    if (!(tag && canSeeTag(tag, viewerMemberId))) {
      throw new NotFoundException(appError('STORAGE_TAG_NOT_FOUND'));
    }
    return tag;
  }

  private requireName(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new BadRequestException(appError('TAG_NAME_REQUIRED'));
    }
    return trimmed;
  }

  private cleanDescription(description: string | null | undefined): string | null {
    const trimmed = description?.trim();
    return trimmed ? trimmed : null;
  }

  private async usageCounts(
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<Map<string, number>> {
    const rows: Array<{ tagId: string; count: string }> = await this.tagRepository.query(
      `SELECT u.tag_id AS "tagId", COUNT(*) AS count
         FROM (
           SELECT st.tag_id FROM statement_tags st
             JOIN statements s ON s.id = st.statement_id AND s.deleted_at IS NULL
            WHERE st.tag_id IN (SELECT id FROM tags WHERE workspace_id = $1)
           UNION ALL
           SELECT rt.tag_id FROM receipt_tags rt
             JOIN receipts r ON r.id = rt.receipt_id AND r.deleted_at IS NULL
            WHERE rt.tag_id IN (SELECT id FROM tags WHERE workspace_id = $1)
           UNION ALL
           -- A row of a statement in the trash counts nowhere, like the statement;
           -- another member's private rows stay out, as on the tag page (see perTag).
           SELECT tt.tag_id FROM transaction_tags tt
             JOIN transactions t ON t.id = tt.transaction_id
             LEFT JOIN statements ts ON ts.id = t.statement_id
            WHERE tt.tag_id IN (SELECT id FROM tags WHERE workspace_id = $1)
              AND (t.statement_id IS NULL OR ts.deleted_at IS NULL)
              AND ${readablePrivateSql('t', '$2')}
           UNION ALL
           SELECT pt.tag_id FROM payable_tags pt
             JOIN payables p ON p.id = pt.payable_id AND p.deleted_at IS NULL
            WHERE pt.tag_id IN (SELECT id FROM tags WHERE workspace_id = $1)
         ) u
        GROUP BY u.tag_id`,
      [workspaceId, viewerMemberId],
    );
    return new Map(rows.map(row => [row.tagId, Number(row.count)]));
  }
}
