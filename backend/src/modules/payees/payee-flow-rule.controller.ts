import { Controller, Get, Put } from '@nestjs/common';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import {
  PayeeChangeResult,
  PayeeFlowRule,
  PayeeParams,
  SetPayeeFlowRuleBody,
} from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PayeeFlowRuleService } from './payee-flow-rule.service';

/** Count every transfer to a crypto address as income or spending. */
@Controller('payees/:id/counts-as-flow')
export class PayeeFlowRuleController {
  constructor(private readonly flowRule: PayeeFlowRuleService) {}

  @Get()
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(PayeeFlowRule)
  async get(@SchemaParams(PayeeParams) { id }: PayeeParams, @WorkspaceId() workspaceId: string) {
    return this.flowRule.get(workspaceId, id);
  }

  @Put()
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(PayeeChangeResult)
  async set(
    @SchemaParams(PayeeParams) { id }: PayeeParams,
    @SchemaBody(SetPayeeFlowRuleBody) { countsAsFlow }: SetPayeeFlowRuleBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.flowRule.set(workspaceId, user.id, id, countsAsFlow);
  }
}
