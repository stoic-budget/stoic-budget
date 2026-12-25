import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Receipt } from '@/entities/receipt.entity';
import type { Transaction } from '@/entities/transaction.entity';
import { assertAttachableRow } from '@/modules/receipts/helpers/attachable-row';

const expense = { parsedData: { transactionType: 'expense' } } as unknown as Receipt;
const PICKED = 'row-1';

const row = (over: Partial<Transaction> = {}) =>
  ({
    isPrivate: false,
    ownerMemberId: null,
    isDuplicate: false,
    transferPairId: null,
    splitGroupId: null,
    transactionType: 'expense',
    ...over,
  }) as Transaction;

const codeOf = (fn: () => void): string | undefined => {
  try {
    fn();
  } catch (error) {
    if (error instanceof ConflictException || error instanceof NotFoundException) {
      return (error.getResponse() as { code?: string }).code;
    }
    throw error;
  }
  return undefined;
};

describe('assertAttachableRow (#1795)', () => {
  it.each([
    ['a duplicate', { isDuplicate: true }, 'RECEIPT_ATTACH_TARGET_DUPLICATE'],
    ['a transfer leg', { transferPairId: 'pair-1' }, 'RECEIPT_ATTACH_TARGET_TRANSFER'],
    ['a split part', { splitGroupId: 'group-1' }, 'RECEIPT_ATTACH_TARGET_SPLIT_PART'],
    ['money coming in', { transactionType: 'income' }, 'RECEIPT_ATTACH_TARGET_OTHER_DIRECTION'],
  ] as Array<[string, Partial<Transaction>, string]>)(
    'refuses %s picked by hand, by name',
    (_, over, code) => {
      expect(codeOf(() => assertAttachableRow(row(over), expense, null, PICKED))).toBe(code);
    },
  );

  it('takes a plain row of the same direction', () => {
    expect(codeOf(() => assertAttachableRow(row(), expense, null, PICKED))).toBeUndefined();
  });

  it('leaves the stored suggestion alone: only a row picked by hand is checked', () => {
    expect(codeOf(() => assertAttachableRow(row({ isDuplicate: true }), expense, null, undefined))).toBeUndefined();
  });

  it("does not find another member's private row, nor a missing one", () => {
    const theirs = row({ isPrivate: true, ownerMemberId: 'member-2' });
    expect(codeOf(() => assertAttachableRow(theirs, expense, 'member-1', PICKED))).toBe(
      'RECEIPT_ATTACH_TARGET_NOT_FOUND',
    );
    expect(codeOf(() => assertAttachableRow(null, expense, null, PICKED))).toBe(
      'RECEIPT_ATTACH_TARGET_NOT_FOUND',
    );
  });
});
