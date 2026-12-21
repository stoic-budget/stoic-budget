import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { assertWritableRows } from '../../common/utils/private-row-writes.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import {
  DetectTransfersBody,
  LinkReimbursementBody,
  LinkTransferBody,
  ReimbursementCandidates,
  TransactionCandidates,
  TransactionParams,
  TransferToAccountBody,
} from '../../contracts';
import {
  PairUnlinked,
  ReimbursementLinked,
  TransferLinked,
  TransfersDetected,
  TransferToAccountResult,
} from '../../contracts/transactions/transaction-record';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReimbursementService } from './services/reimbursement.service';
import { TransferFeeService } from './services/transfer-fee.service';
import { TransferPairingService } from './services/transfer-pairing.service';
import { TransferToAccountService } from './services/transfer-to-account.service';

/** Transfers between the user's own accounts and reimbursements: the rows paired with each other. */
@Controller('transactions')
export class TransactionPairingController {
  constructor(
    private readonly transferPairingService: TransferPairingService,
    private readonly transferToAccountService: TransferToAccountService,
    private readonly transferFeeService: TransferFeeService,
    private readonly reimbursementService: ReimbursementService,
    private readonly dataSource: DataSource,
  ) {}

  /** Pairs the legs of transfers between the user's own accounts and writes them. */
  @Post('transfers/detect')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(TransfersDetected)
  async detectTransfers(
    @SchemaBody(DetectTransfersBody) body: DetectTransfersBody,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.transferPairingService.detectAndApply(
      workspaceId,
      body.statementId ?? undefined,
      selfMemberId,
    );
  }

  @Get(':id/transfer-candidates')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(TransactionCandidates)
  async transferCandidates(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const data = await this.transferPairingService.candidates(workspaceId, id);
    return { data: redactPrivateRows(data, selfMemberId) };
  }

  @Post(':id/link-transfer')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(TransferLinked)
  async linkTransfer(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @SchemaBody(LinkTransferBody) body: LinkTransferBody,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await assertWritableRows(
      this.dataSource.manager,
      workspaceId,
      [id, body.otherId],
      selfMemberId,
    );
    if (body.bookFee) await this.transferFeeService.check(workspaceId, id, body.otherId);
    const transferPairId = await this.transferPairingService.link(workspaceId, id, body.otherId);
    if (body.bookFee) await this.transferFeeService.book(workspaceId, transferPairId);
    return { transferPairId };
  }

  @Post(':id/transfer-to-account')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(TransferToAccountResult)
  async transferToAccount(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @SchemaBody(TransferToAccountBody) body: TransferToAccountBody,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await assertWritableRows(this.dataSource.manager, workspaceId, [id], selfMemberId);
    return this.transferToAccountService.transferToAccount(workspaceId, id, body.walletId);
  }

  @Post(':id/unlink-transfer')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(PairUnlinked)
  async unlinkTransfer(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await assertWritableRows(this.dataSource.manager, workspaceId, [id], selfMemberId, {
      transferLegs: true,
    });
    await this.transferPairingService.unlink(workspaceId, id);
    return { unlinked: true };
  }

  @Get(':id/reimbursement-candidates')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(ReimbursementCandidates)
  async reimbursementCandidates(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    // Only rows the viewer may read are offered; redacting stays as a second guard.
    const data = await this.reimbursementService.candidates(workspaceId, id, selfMemberId);
    return { data: redactPrivateRows(data, selfMemberId) };
  }

  @Post(':id/link-reimbursement')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(ReimbursementLinked)
  async linkReimbursement(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @SchemaBody(LinkReimbursementBody) body: LinkReimbursementBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await assertWritableRows(
      this.dataSource.manager,
      workspaceId,
      [id, body.expenseId],
      selfMemberId,
    );
    return this.reimbursementService.link(workspaceId, id, body.expenseId, user.id);
  }

  @Post(':id/unlink-reimbursement')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(PairUnlinked)
  async unlinkReimbursement(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    // A full refund is a pair too: unlinking it clears the expense's side as well.
    await assertWritableRows(this.dataSource.manager, workspaceId, [id], selfMemberId, {
      transferLegs: true,
    });
    await this.reimbursementService.unlink(workspaceId, id, user.id);
    return { unlinked: true };
  }
}
