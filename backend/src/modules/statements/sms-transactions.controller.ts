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

const DAY_MS = 86_400_000;

/**
 * The sender's own day, at noon UTC so it stays that day in any server zone.
 * Every time zone is within a day of UTC: a day further off is a wrong clock,
 * and the server's own day is used instead.
 */
function senderDay(receivedOn: string | null | undefined): Date | undefined {
  if (!receivedOn) {
    return undefined;
  }
  const day = new Date(`${receivedOn}T12:00:00Z`);
  return Math.abs(day.getTime() - Date.now()) <= DAY_MS * 1.5 ? day : undefined;
}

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
          received: senderDay(body.receivedOn),
        }),
    );
    return cached ? { ...data, cached: true } : data;
  }
}
