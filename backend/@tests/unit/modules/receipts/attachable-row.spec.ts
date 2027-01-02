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
    id: 'row-1',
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

/** A manager whose only statement is `statement` (null: none) and whose rows by id are `rows`. */
const managerWith = (
  statement: Partial<Statement> | null,
  rows: Partial<Transaction>[] = [],
  counts = true,
) => {
  const query = {
    where: () => query,
    andWhere: () => query,
    getExists: vi.fn().mockResolvedValue(counts),
  };
  return {
    getRepository: () => ({
      findOne: vi.fn().mockResolvedValue(statement),
      find: vi.fn().mockResolvedValue(rows),
      createQueryBuilder: () => query,
    }),
  } as unknown as EntityManager;
};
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

  it('refuses a row that is not counted in spending, picked or suggested', async () => {
    const uncounted = managerWith(null, [], false);
    expect(await codeOf(() => attachableRow(uncounted, row(), expense, PICKED))).toBe(
      'RECEIPT_ATTACH_TARGET_NOT_COUNTED',
    );
  });

  it('takes a plain row of the same direction, and one on a statement that was read', async () => {
    const plain = row();
    await expect(attachableRow(noStatement, plain, expense, PICKED)).resolves.toBe(plain);
    const read = managerWith({ status: 'completed' as Statement['status'], deletedAt: null });
    const onStatement = row({ statementId: 'statement-1' });
    await expect(attachableRow(read, onStatement, expense, PICKED)).resolves.toBe(onStatement);
  });

  describe('the stored suggestion, when the approve names no row', () => {
    const STORED = { viewerMemberId: 'member-1' };
    const suggesting = (...ids: string[]) =>
      ({
        ...expense,
        workspaceId: 'workspace-1',
        metadata: { transactionMatch: { transactionIds: ids, kind: 'single' } },
      }) as unknown as Receipt;

    it.each([
      ['a duplicate', { isDuplicate: true }],
      ['a transfer leg', { transferPairId: 'pair-1' }],
      ['a split part', { splitGroupId: 'group-1' }],
      ['money coming in', { transactionType: 'income' }],
    ] as Array<[string, Partial<Transaction>]>)('is refused as stale when it is %s', async (_, over) => {
      expect(
        await codeOf(() => attachableRow(noStatement, row(over), suggesting('row-1'), STORED)),
      ).toBe('RECEIPT_SUGGESTION_STALE');
    });

    it('says to wait for a row still pending, never to book new: that would count it twice', async () => {
      expect(
        await codeOf(() => attachableRow(noStatement, row({ isPending: true }), suggesting('row-1'), STORED)),
      ).toBe('RECEIPT_SUGGESTION_PENDING');
    });

    it("is unavailable, not stale or pending, when another member's private row has also stopped counting", async () => {
      // Readability first: the member learns nothing of the state of a row they may not read.
      for (const over of [{ isPending: true }, { isDuplicate: true }]) {
        const theirs = row({ isPrivate: true, ownerMemberId: 'member-2', ...over });
        expect(await codeOf(() => attachableRow(noStatement, theirs, suggesting('row-1'), STORED))).toBe(
          'RECEIPT_SUGGESTION_UNAVAILABLE',
        );
      }
    });

    it('is refused as stale when its statement is in the trash, or the row is gone', async () => {
      const trashed = managerWith({ status: 'completed' as Statement['status'], deletedAt: new Date() });
      const onStatement = row({ statementId: 'statement-1' });
      expect(await codeOf(() => attachableRow(trashed, onStatement, suggesting('row-1'), STORED))).toBe(
        'RECEIPT_SUGGESTION_STALE',
      );
      expect(await codeOf(() => attachableRow(noStatement, null, suggesting('row-1'), STORED))).toBe(
        'RECEIPT_SUGGESTION_STALE',
      );
    });

    it("is refused as unavailable when any row it names is another member's private row", async () => {
      const theirs = { id: 'row-2', isPrivate: true, ownerMemberId: 'member-2' };
      const manager = managerWith(null, [theirs]);
      expect(await codeOf(() => attachableRow(manager, row(), suggesting('row-1', 'row-2'), STORED))).toBe(
        'RECEIPT_SUGGESTION_UNAVAILABLE',
      );
      const privateTarget = row({ isPrivate: true, ownerMemberId: 'member-2' });
      expect(
        await codeOf(() => attachableRow(noStatement, privateTarget, suggesting('row-1'), STORED)),
      ).toBe('RECEIPT_SUGGESTION_UNAVAILABLE');
    });

    it('is used when every row is readable and the row counts', async () => {
      const mine = { id: 'row-2', isPrivate: true, ownerMemberId: 'member-1' };
      const target = row({ isPrivate: true, ownerMemberId: 'member-1' });
      await expect(
        attachableRow(managerWith(null, [mine]), target, suggesting('row-1', 'row-2'), STORED),
      ).resolves.toBe(target);
    });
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
