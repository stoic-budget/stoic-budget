import { Controller, Get, Optional, Post, Req, UseInterceptors } from '@nestjs/common';
import { Schema } from 'effect';
import { DataSource } from 'typeorm';
import {
  CurrentWorkspaceRole,
  WorkspaceId,
  WorkspaceMemberId,
} from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { toEnum } from '../../common/effect/to-enum';
import { Permission } from '../../common/enums/permissions.enum';
import { HideInternalColumnsInterceptor } from '../../common/interceptors/hide-internal-columns.interceptor';
import { StripKeysInterceptor } from '../../common/interceptors/strip-keys.interceptor';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { ACCOUNT_KEYS } from '../../common/utils/sensitive-keys.util';
import {
  AuditEvent,
  AuditEventList,
  AuditEventPage,
  AuditRollbackResult,
  WorkspaceActivity,
} from '../../contracts';
import {
  AuditBatchParams,
  AuditEntityParams,
  AuditEventParams,
  AuditEventsQuery,
  WorkspaceActivityQuery,
} from '../../contracts/requests/audit';
import { ActorType, AuditAction, EntityType, Severity } from '../../entities/audit-event.entity';
import { type User, UserRole } from '../../entities/user.entity';
import { WorkspaceKind } from '../../entities/workspace.entity';
import type { WorkspaceRole } from '../../entities/workspace-member.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PayPeriodService } from '../pay-period/pay-period.service';
import { periodDaysOfKey } from '../pay-period/pay-period-dates';
import { AuditService } from './audit.service';
import { assertMayRollBack } from './rollback/rollback-guards';
import { withRollbackOffers } from './rollback/rollback-offers';

@Controller('audit-events')
// Events join their actor's account row; members see the person only.
// Events written before the trail was cleaned still hold account details: strip them on the way out.
@UseInterceptors(HideInternalColumnsInterceptor, new StripKeysInterceptor(ACCOUNT_KEYS))
export class AuditController {
  constructor(
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource,
    @Optional() private readonly payPeriods?: PayPeriodService,
  ) {}

  @Get()
  @WorkspaceAuth(Permission.AUDIT_VIEW)
  @SchemaResponse(AuditEventPage)
  async list(
    @WorkspaceId() workspaceIdFromContext: string,
    @SchemaQuery(AuditEventsQuery) query: AuditEventsQuery,
    @CurrentUser() user: User,
    @WorkspaceMemberId() selfMemberId: string | null,
    @CurrentWorkspaceRole() role: WorkspaceRole | null,
    @Req() req: AuthenticatedRequest,
  ) {
    const page = await this.auditService.findEvents({
      ...query,
      workspaceId: workspaceIdFromContext,
      entityType: toEnum(EntityType, query.entityType),
      actorType: toEnum(ActorType, query.actorType),
      action: toEnum(AuditAction, query.action),
      severity: toEnum(Severity, query.severity),
    });
    // Each entry says whether this person may roll it back now, as the rollback decides.
    const asker = {
      workspaceId: workspaceIdFromContext,
      role,
      selfMemberId,
      serverAdmin: user.role === UserRole.ADMIN,
      workspace: req.workspace ?? null,
      // The rollback route refuses a past version and a scoped key before it looks.
      mayWrite:
        req.workspace?.kind !== WorkspaceKind.VERSION &&
        !(req.apiKey && req.apiKey.scopes !== null),
    };
    return { ...page, data: await withRollbackOffers(this.dataSource.manager, page.data, asker) };
  }

  /**
   * Who in the household did what lately.
   *
   * Behind `TRANSACTION_VIEW`, not `AUDIT_VIEW`: everyone sharing the money can
   * see each other move it. The full audit — sign-ins, keys, member changes,
   * before/after of every edit — stays with the owner and the admins.
   * `month` is the workspace's own month (Settings → Start of the month), the
   * one the Overview names.
   */
  @Get('activity')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(WorkspaceActivity)
  async activity(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(WorkspaceActivityQuery) { limit, month }: WorkspaceActivityQuery,
  ) {
    const period = month && periodDaysOfKey(await this.payPeriods?.contextFor(workspaceId), month);
    return {
      items: await this.auditService.findWorkspaceActivity(workspaceId, limit, period || undefined),
    };
  }

  @Get('entity/:entityType/:entityId')
  @WorkspaceAuth(Permission.AUDIT_VIEW)
  @SchemaResponse(AuditEventList)
  async getByEntity(
    @SchemaParams(AuditEntityParams) { entityType, entityId }: AuditEntityParams,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.auditService.findEventsByEntity(
      toEnum(EntityType, entityType),
      entityId,
      workspaceId,
    );
  }

  @Get('batch/:batchId')
  @WorkspaceAuth(Permission.AUDIT_VIEW)
  @SchemaResponse(AuditEventList)
  async getByBatch(
    @SchemaParams(AuditBatchParams) { batchId }: AuditBatchParams,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.auditService.findEventsByBatch(batchId, workspaceId);
  }

  @Get(':id')
  @WorkspaceAuth(Permission.AUDIT_VIEW)
  // An id outside the workspace answers an empty body, as before.
  @SchemaResponse(Schema.NullOr(AuditEvent))
  async getOne(
    @SchemaParams(AuditEventParams) { id }: AuditEventParams,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.auditService.findEventById(id, workspaceId);
  }

  /**
   * Undo of one entry, by the workspace's owner or an admin: the role they hold
   * here, not the server-wide one (see `assertMayRollBack`). No permission is
   * declared, so a scoped API key (whose `audit_view` is a read scope) cannot
   * reach this write.
   */
  @Post(':id/rollback')
  @WorkspaceAuth()
  @SchemaResponse(AuditRollbackResult)
  async rollback(
    @SchemaParams(AuditEventParams) { id }: AuditEventParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @CurrentWorkspaceRole() role: WorkspaceRole | null,
  ) {
    const asker = { workspaceId, role, selfMemberId, serverAdmin: user.role === UserRole.ADMIN };
    await assertMayRollBack(this.dataSource.manager, id, asker);
    return this.auditService.rollback(id, user.id, workspaceId);
  }
}
