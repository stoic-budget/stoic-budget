import { Controller, Get } from '@nestjs/common';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { GoalParams, GoalPurchaseCandidates } from '../../contracts';
import { GoalPurchaseService } from './goal-purchase.service';

/** What may have been bought with a goal, asked when it is marked done. */
@Controller('goals')
export class GoalPurchaseController {
  constructor(private readonly purchaseService: GoalPurchaseService) {}

  @Get(':id/purchase-candidates')
  @WorkspaceAuth(Permission.GOAL_VIEW, Permission.TRANSACTION_VIEW)
  @SchemaResponse(GoalPurchaseCandidates)
  async candidates(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.purchaseService.candidates(workspaceId, id, selfMemberId);
  }
}
