import { Controller, Delete, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { assertWritableRows } from '../../common/utils/private-row-writes.util';
import { OwedForTransaction, OwedToMeList, SetOwedBody, TransactionParams } from '../../contracts';
import { OwedToMeService } from './owed-to-me.service';

/** The list of people who owe money for expenses paid on their behalf, and the mark on one expense. */
@Controller('owed-to-me')
export class OwedToMeController {
  constructor(
    private readonly service: OwedToMeService,
    private readonly dataSource: DataSource,
  ) {}

  @Get()
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(OwedToMeList)
  list(@WorkspaceId() workspaceId: string, @WorkspaceMemberId() memberId: string | null) {
    return this.service.list(workspaceId, memberId);
  }

  @Get('transactions/:id')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(OwedForTransaction)
  forTransaction(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() memberId: string | null,
  ) {
    return this.service.forTransaction(workspaceId, id, memberId);
  }

  @Put('transactions/:id')
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(OwedForTransaction)
  async set(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @SchemaBody(SetOwedBody) body: SetOwedBody,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() memberId: string | null,
  ) {
    await assertWritableRows(this.dataSource.manager, workspaceId, [id], memberId);
    await this.service.set(workspaceId, id, body.person, body.amount);
    return this.service.forTransaction(workspaceId, id, memberId);
  }

  @Delete('transactions/:id')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(OwedForTransaction)
  async clear(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() memberId: string | null,
  ) {
    await assertWritableRows(this.dataSource.manager, workspaceId, [id], memberId);
    await this.service.clear(workspaceId, id);
    return { owed: null };
  }

  @Post('transactions/:id/write-off')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(OwedForTransaction)
  async writeOff(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() memberId: string | null,
  ) {
    await assertWritableRows(this.dataSource.manager, workspaceId, [id], memberId);
    await this.service.writeOff(workspaceId, id);
    return this.service.forTransaction(workspaceId, id, memberId);
  }
}
