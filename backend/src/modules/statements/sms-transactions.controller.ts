import { Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { IdempotencyService } from '../../common/services/idempotency.service';
import { CreateFromSmsBody, SmsTransactions } from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SmsTransactionService } from './sms-transaction.service';

/** A bank's text message pasted or shared into the app: rows waiting in Review. */
@Controller('statements')
export class SmsTransactionsController {
  constructor(
    private readonly smsTransactions: SmsTransactionService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Post('sms')
  @HttpCode(HttpStatus.CREATED)
  @WorkspaceAuth(Permission.STATEMENT_UPLOAD)
  @SchemaResponse(SmsTransactions)
  async createFromSms(
    @SchemaBody(CreateFromSmsBody) body: CreateFromSmsBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<SmsTransactions> {
    const { data, cached } = await this.idempotencyService.once(
      idempotencyKey,
      user.id,
      workspaceId,
      () =>
        this.smsTransactions.create({
          user,
          workspaceId,
          text: body.text,
          walletId: body.walletId,
          channel: 'paste',
          // Noon of that day: whatever the server's zone, it stays the same day.
          received: body.receivedOn ? new Date(`${body.receivedOn}T12:00:00Z`) : undefined,
        }),
    );
    return cached ? { ...data, cached: true } : data;
  }
}
