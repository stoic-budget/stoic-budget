import { Controller, Delete, Get, Patch, Post } from '@nestjs/common';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { deletedResponse } from '../../common/utils/responses.util';
import {
  CreateHabitBody,
  HabitList,
  HabitParams,
  HabitPayeeForgotten,
  HabitPayeeParams,
  HabitsQuery,
  MessageResult,
  RestoreHabitPayeeBody,
  StorageTag,
  UpdateHabitBody,
} from '../../contracts';
import { HabitsService } from './habits.service';

/**
 * The viewer's own habits. No audit entries: a habit is private, and the
 * workspace's admins read the audit trail.
 */
@Controller('habits')
export class HabitsController {
  constructor(private readonly habitsService: HabitsService) {}

  @Get()
  @WorkspaceAuth(Permission.TAG_VIEW)
  @SchemaResponse(HabitList)
  async list(
    @SchemaQuery(HabitsQuery) query: HabitsQuery,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.habitsService.list(workspaceId, selfMemberId, query.month);
  }

  @Post()
  @WorkspaceAuth(Permission.TAG_CREATE)
  @SchemaResponse(StorageTag)
  async create(
    @SchemaBody(CreateHabitBody) body: CreateHabitBody,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.habitsService.create(workspaceId, selfMemberId, body);
  }

  @Patch(':id')
  @WorkspaceAuth(Permission.TAG_EDIT)
  @SchemaResponse(StorageTag)
  async update(
    @SchemaParams(HabitParams) { id }: HabitParams,
    @SchemaBody(UpdateHabitBody) body: UpdateHabitBody,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.habitsService.update(workspaceId, selfMemberId, id, body);
  }

  @Delete(':id')
  @WorkspaceAuth(Permission.TAG_DELETE)
  @SchemaResponse(MessageResult)
  async remove(
    @SchemaParams(HabitParams) { id }: HabitParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await this.habitsService.remove(workspaceId, selfMemberId, id);
    return deletedResponse('Habit');
  }

  /** "Not this payee": the habit forgets the payee and comes off its rows. */
  @Delete(':id/payees/:payeeId')
  @WorkspaceAuth(Permission.TAG_EDIT)
  @SchemaResponse(HabitPayeeForgotten)
  async forgetPayee(
    @SchemaParams(HabitPayeeParams) { id, payeeId }: HabitPayeeParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.habitsService.forgetPayee(workspaceId, selfMemberId, id, payeeId);
  }

  /** Undo of "not this payee": the payee and what the forget answered come back. */
  @Post(':id/payees')
  @WorkspaceAuth(Permission.TAG_EDIT)
  @SchemaResponse(MessageResult)
  async restorePayee(
    @SchemaParams(HabitParams) { id }: HabitParams,
    @SchemaBody(RestoreHabitPayeeBody) body: RestoreHabitPayeeBody,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await this.habitsService.restorePayee(workspaceId, selfMemberId, id, body);
    return { message: 'Habit payee restored' };
  }
}
