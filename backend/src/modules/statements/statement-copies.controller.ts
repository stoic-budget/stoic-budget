import { Controller, Get } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { StatementCopiesQuery, StatementParams } from '../../contracts';
import { StatementCopies } from '../../contracts/statements/statement-writes';
import { StatementTrashService } from './statement-trash.service';

/** What moving a statement to the trash would change elsewhere, asked before it is moved. */
@Controller('statements')
export class StatementCopiesController {
  constructor(private readonly trash: StatementTrashService) {}

  @Get(':id/copies')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @ApiOperation({ summary: 'Rows elsewhere that would count in place of its rows in the trash' })
  @SchemaResponse(StatementCopies)
  copies(
    @SchemaParams(StatementParams) { id }: StatementParams,
    @SchemaQuery(StatementCopiesQuery) query: StatementCopiesQuery,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.trash.copiesElsewhere(id, query.with ?? [], workspaceId);
  }
}
