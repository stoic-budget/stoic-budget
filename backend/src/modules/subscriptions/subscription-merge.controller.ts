import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import {
  MergeSubscriptionBody,
  SubscriptionMergeResult,
  SubscriptionParams,
} from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SubscriptionMergeService } from './subscription-merge.service';

/** A detected subscription that is one already kept; its own controller, the main one is at its size limit. */
@Controller('subscriptions')
export class SubscriptionMergeController {
  constructor(private readonly merges: SubscriptionMergeService) {}

  // Guarded as dismissing a detection is: it edits one subscription and drops a suggestion.
  @Post(':id/merge')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.SUBSCRIPTION_EDIT)
  @SchemaResponse(SubscriptionMergeResult)
  async merge(
    @SchemaParams(SubscriptionParams) { id }: SubscriptionParams,
    @SchemaBody(MergeSubscriptionBody) { targetId }: MergeSubscriptionBody,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    return this.merges.merge(id, targetId, workspaceId, user.id);
  }
}
