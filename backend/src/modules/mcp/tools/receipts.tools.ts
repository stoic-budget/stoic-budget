import { BadRequestException } from '@nestjs/common';
import { Schema } from 'effect';
import { Permission } from '../../../common/enums/permissions.enum';
import { appError } from '../../../common/errors/app-error';
import { ReceiptListPage, ReceiptRecord, type ReceiptsQuery } from '../../../contracts';
import type { ReceiptsService } from '../../receipts/receipts.service';
import { defineTool, type McpTool } from '../mcp-tool';
import { described, Limit, Page, Uuid } from './inputs';

export function receiptTools(receipts: ReceiptsService): McpTool[] {
  return [
    defineTool({
      name: 'list_receipts',
      description:
        'Receipts (scans, uploads, email) with what was read from them and their status. Paginated.',
      input: Schema.Struct({
        status: Schema.optionalKey(
          described(
            Schema.Literals([
              'new',
              'parsed',
              'needs_review',
              'draft',
              'reviewed',
              'approved',
              'rejected',
              'failed',
            ]),
            'needs_review: something to check; approved: booked',
          ),
        ),
        source: Schema.optionalKey(Schema.Literals(['upload', 'telegram', 'scan', 'imap'])),
        categoryId: Schema.optionalKey(Uuid),
        statementId: Schema.optionalKey(described(Uuid, 'The receipt behind a scan’s statement')),
        page: Schema.optionalKey(Page),
        limit: Schema.optionalKey(Limit(100)),
      }),
      permissions: [Permission.STATEMENT_VIEW],
      output: ReceiptListPage,
      readOnly: true,
      run: (ctx, args) =>
        receipts.findAll(ctx.workspaceId, args satisfies ReceiptsQuery, ctx.memberId),
    }),
    defineTool({
      name: 'get_receipt',
      description: 'One receipt: merchant, date, total, line items and the bank rows it may match.',
      input: Schema.Struct({ id: Uuid }),
      permissions: [Permission.STATEMENT_VIEW],
      output: ReceiptRecord,
      readOnly: true,
      run: async (ctx, args) => {
        const receipt = await receipts.findOne(args.id, ctx.workspaceId, ctx.memberId);
        if (!receipt) {
          throw new BadRequestException(appError('MCP_RECEIPT_NOT_FOUND'));
        }
        return receipt;
      },
    }),
    defineTool({
      name: 'approve_receipt',
      description:
        'Book a receipt: attach it to the bank row it documents (`transactionId`), or omit it to use the suggested match (worked out again when none is stored), or pass null to book it as a new expense. If the transaction is later deleted, the receipt goes back to Review, or moves to another part when the transaction was one part of a split and other parts stay; an undo that removes the transaction sends it back to Review.',
      input: Schema.Struct({
        id: Uuid,
        transactionId: Schema.optionalKey(
          described(Schema.NullOr(Uuid), 'Bank row to attach to; null books a new transaction'),
        ),
      }),
      permissions: [Permission.STATEMENT_EDIT],
      readOnly: false,
      run: async (ctx, args) => {
        const result = await receipts.approve(args.id, ctx.workspaceId, ctx.user.id, {
          attachTo: args.transactionId,
          viewerMemberId: ctx.memberId,
        });
        if (!result) {
          throw new BadRequestException(appError('MCP_RECEIPT_NOT_FOUND'));
        }
        // As `get_receipt` and the REST approve answer it: a receipt on another member's private
        // row is not found when this call attached and booked nothing, and no answer names that
        // row. A row this call booked is the caller's own, so its id is always answered.
        const readable = await receipts.findOne(result.receipt.id, ctx.workspaceId, ctx.memberId);
        if (!(readable || result.attached || result.created)) {
          throw new BadRequestException(appError('MCP_RECEIPT_NOT_FOUND'));
        }
        return {
          receiptId: result.receipt.id,
          status: result.receipt.status,
          transactionId: readable || result.created ? result.transaction.id : null,
          attached: result.attached,
        };
      },
    }),
  ];
}
