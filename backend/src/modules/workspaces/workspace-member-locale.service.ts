import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { WorkspaceMember } from '../../entities';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { AuditService } from '../audit/audit.service';

/** The caller's interface language, kept per workspace so one workspace's choice never leaks into another. */
@Injectable()
export class WorkspaceMemberLocaleService {
  private readonly logger = new Logger(WorkspaceMemberLocaleService.name);

  constructor(
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    private readonly auditService: AuditService,
  ) {}

  async setLocale(
    workspaceId: string,
    userId: string,
    locale: string,
  ): Promise<{ locale: string }> {
    const member = await this.memberRepository.findOne({
      where: { workspaceId, userId },
      select: { id: true, locale: true },
    });
    if (!member) {
      throw new ForbiddenException(appError('WORKSPACE_NOT_A_MEMBER'));
    }
    await this.memberRepository.update({ id: member.id, workspaceId }, { locale });
    if (member.locale !== locale) {
      await this.recordChange(workspaceId, userId, member, locale);
    }
    return { locale };
  }

  /** A language switch in the audit log (#1391); it never fails the switch itself. */
  private async recordChange(
    workspaceId: string,
    userId: string,
    member: Pick<WorkspaceMember, 'id' | 'locale'>,
    locale: string,
  ): Promise<void> {
    try {
      await this.auditService.createEvent({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.WORKSPACE_MEMBER,
        entityId: member.id,
        action: AuditAction.UPDATE,
        diff: { before: { locale: member.locale ?? null }, after: { locale } },
        isUndoable: false,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Audit event failed for member ${member.id} language: ${message}`);
    }
  }
}
