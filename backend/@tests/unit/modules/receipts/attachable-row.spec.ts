import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Receipt } from '@/entities/receipt.entity';
import type { Statement } from '@/entities/statement.entity';
import type { Transaction } from '@/entities/transaction.entity';
import { attachableRow } from '@/modules/receipts/helpers/attachable-row';

const expense = { parsedData: { transactionType: 'expense' } } as unknown as Receipt;
const PICKED = { attachTo: 'row-1', viewerMemberId: null };

const row = (over: Partial<Transaction> = {}) =>
  ({
    isPrivate: false,
    ownerMemberId: null,
    isDuplicate: false,
    transferPairId: null,
    splitGroupId: null,
    transactionType: 'expense',
    isPending: false,
    statementId: null,
    workspaceId: 'workspace-1',
    ...over,
  }) as Transaction;

/** A manager whose only statement is `statement` (null: none). */
const managerWith = (statement: Partial<Statement> | null) =>
  ({
    getRepository: () => ({ findOne: vi.fn().mockResolvedValue(statement) }),
  }) as unknown as EntityManager;
const noStatement = managerWith(null);

const codeOf = async (run: () => Promise<unknown>): Promise<string | undefined> => {
  try {
    await run();
  } catch (error) {
    if (error instanceof ConflictException || error instanceof NotFoundException) {
      return (error.getResponse() as { code?: string }).code;
    }
    throw error;
  }
  return undefined;
};

describe('attachableRow (#1795)', () => {
  it.each([
    ['a duplicate', { isDuplicate: true }, 'RECEIPT_ATTACH_TARGET_DUPLICATE'],
    ['a transfer leg', { transferPairId: 'pair-1' }, 'RECEIPT_ATTACH_TARGET_TRANSFER'],
    ['a split part', { splitGroupId: 'group-1' }, 'RECEIPT_ATTACH_TARGET_SPLIT_PART'],
    ['money coming in', { transactionType: 'income' }, 'RECEIPT_ATTACH_TARGET_OTHER_DIRECTION'],
    ['a row pending at the bank', { isPending: true }, 'RECEIPT_ATTACH_TARGET_PENDING'],
  ] as Array<[string, Partial<Transaction>, string]>)(
    'refuses %s picked by hand, by name',
    async (_, over, code) => {
      expect(await codeOf(() => attachableRow(noStatement, row(over), expense, PICKED))).toBe(code);
    },
  );

  it.each([
    ['still being read', { status: 'processing', deletedAt: null }, 'RECEIPT_ATTACH_TARGET_STATEMENT_READING'],
    ['that could not be read', { status: 'error', deletedAt: null }, 'RECEIPT_ATTACH_TARGET_STATEMENT_FAILED'],
    ['in the trash', { status: 'completed', deletedAt: new Date() }, 'RECEIPT_ATTACH_TARGET_STATEMENT_TRASHED'],
  ] as Array<[string, Partial<Statement>, string]>)(
    'refuses a row on a statement %s',
    async (_, statement, code) => {
      const onStatement = row({ statementId: 'statement-1' });
      expect(
        await codeOf(() => attachableRow(managerWith(statement), onStatement, expense, PICKED)),
      ).toBe(code);
    },
  );

  it('takes a plain row of the same direction, and one on a statement that was read', async () => {
    const plain = row();
    await expect(attachableRow(noStatement, plain, expense, PICKED)).resolves.toBe(plain);
    const read = managerWith({ status: 'completed' as Statement['status'], deletedAt: null });
    const onStatement = row({ statementId: 'statement-1' });
    await expect(attachableRow(read, onStatement, expense, PICKED)).resolves.toBe(onStatement);
  });

  it('leaves the stored suggestion alone: only a row picked by hand is checked', async () => {
    const stored = { viewerMemberId: null };
    expect(
      await codeOf(() => attachableRow(noStatement, row({ isPending: true }), expense, stored)),
    ).toBeUndefined();
  });

  it("does not find another member's private row, nor a missing one", async () => {
    const theirs = row({ isPrivate: true, ownerMemberId: 'member-2' });
    const asMemberOne = { ...PICKED, viewerMemberId: 'member-1' };
    expect(await codeOf(() => attachableRow(noStatement, theirs, expense, asMemberOne))).toBe(
      'RECEIPT_ATTACH_TARGET_NOT_FOUND',
    );
    expect(await codeOf(() => attachableRow(noStatement, null, expense, PICKED))).toBe(
      'RECEIPT_ATTACH_TARGET_NOT_FOUND',
    );
  });
});
