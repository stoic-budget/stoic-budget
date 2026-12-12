import { Controller, Get } from '@nestjs/common';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { TopLeaderboard, TopLeaderboardQuery } from '../../contracts';
import { TopLeaderboardReport } from './top-leaderboard.report';

@Controller('reports')
export class TopLeaderboardController {
  constructor(private readonly report: TopLeaderboardReport) {}

  /** The Top categories, payees and spenders tables of the statements page. */
  @Get('top-leaderboard')
  @WorkspaceAuth(Permission.REPORT_VIEW)
  @SchemaResponse(TopLeaderboard)
  getTopLeaderboard(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(TopLeaderboardQuery) query: TopLeaderboardQuery,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.report.getTopLeaderboard(workspaceId, query, selfMemberId);
  }
}
