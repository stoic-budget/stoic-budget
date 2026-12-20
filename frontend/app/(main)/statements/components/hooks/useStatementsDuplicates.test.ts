import { describe, expect, it } from 'vitest';
import { buildDuplicateGroupsFromStatements } from './useStatementsDuplicates';

const texts = { sameReason: 'Same', manualReason: 'Manual', manualGroup: 'Group' };

/** A finished CSV upload; two of them differ only by id and file name. */
const statement = (id: string, fileName: string, totalTransactions: number) => ({
  id,
  source: 'upload',
  bankName: 'other',
  status: 'needs_review',
  createdAt: '2026-12-01T10:00:00.000Z',
  fileName,
  totalTransactions,
  totalDebit: '0.00',
  totalCredit: '0.00',
  currency: 'EUR',
});

describe('buildDuplicateGroupsFromStatements', () => {
  it('does not call two empty statements duplicates of each other', () => {
    const empties = [statement('a', 'header-only.csv', 0), statement('b', 'other-empty.csv', 0)];

    const meta = buildDuplicateGroupsFromStatements(empties, {}, 'Scanning', texts);

    expect(meta.size).toBe(0);
  });

  it('still pairs two statements with the same rows and totals', () => {
    const twins = [statement('a', 'march.csv', 3), statement('b', 'march-again.csv', 3)];

    const meta = buildDuplicateGroupsFromStatements(twins, {}, 'Scanning', texts);

    expect([...meta.keys()].sort()).toEqual(['a', 'b']);
  });
});
