import { Controller, HttpCode, Post, UseInterceptors } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { HideInternalColumnsInterceptor } from '../../common/interceptors/hide-internal-columns.interceptor';
import {
  AddStatementRowBody,
  ReprocessStatementQuery,
  StatementParams,
  StatementRecheck,
  StatementWritten,
} from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MixedTotalsInterceptor } from './mixed-totals.interceptor';
import { StatementRowsService } from './statement-rows.service';
import { StatementsService } from './statements.service';

/** A statement's rows corrected by hand, and its checks held against them. */
@Controller('statements')
export class StatementRowsController {
  constructor(
    private readonly rows: StatementRowsService,
    private readonly statementsService: StatementsService,
  ) {}

  @Post(':id/reprocess')
  @UseInterceptors(HideInternalColumnsInterceptor, MixedTotalsInterceptor)
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @SchemaResponse(StatementWritten)
  async reprocess(
    @SchemaParams(StatementParams) { id }: StatementParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(ReprocessStatementQuery) { mode, decimalMark }: ReprocessStatementQuery,
  ) {
    // The mark the rows were read with already: record the answer, read nothing again.
    const same = decimalMark
      ? await this.rows.answerDecimalMark(id, user.id, workspaceId, decimalMark)
      : null;
    // A chosen decimal mark re-reads every row (merge would keep hand-edited rows at the old
    // scale beside new ones at the new); otherwise merge keeps the user's edits.
    return (
      same ??
      this.statementsService.reprocess(
        id,
        user.id,
        workspaceId,
        decimalMark ? 'replace' : mode || 'merge',
        decimalMark,
      )
    );
  }

  @Post(':id/rows')
  @HttpCode(200)
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({ summary: 'Add a row the reading missed, then check the statement again' })
  @SchemaResponse(StatementRecheck)
  addRow(
    @SchemaParams(StatementParams) { id }: StatementParams,
    @SchemaBody(AddStatementRowBody) body: AddStatementRowBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.rows.addRow(id, user.id, workspaceId, body);
  }

  @Post(':id/recheck')
  @HttpCode(200)
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({ summary: "Hold the statement's checks against its rows as they are now" })
  @SchemaResponse(StatementRecheck)
  recheck(
    @SchemaParams(StatementParams) { id }: StatementParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.rows.recheck(id, user.id, workspaceId);
  }
}
