import { Controller, Get } from '@nestjs/common';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { TransactionHomeValue, TransactionParams } from '../../contracts';
import { TransactionHomeValueService } from './services/transaction-home-value.service';

@Controller('transactions')
export class TransactionHomeValueController {
  constructor(private readonly homeValues: TransactionHomeValueService) {}

  /** What a foreign-currency row is worth in the workspace currency, at its day's rate. */
  @Get(':id/home-value')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(TransactionHomeValue)
  homeValue(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.homeValues.homeValue(id, workspaceId, selfMemberId);
  }
}
