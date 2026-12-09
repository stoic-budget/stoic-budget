import { labelOf } from '../../../../src/modules/reports/top-leaderboard.report';

const row = (over: Record<string, unknown> = {}) => ({ statementId: 'doc-1', statement: { bankName: 'ACME Bank' }, ...over }) as never;

describe('top leaderboard labels', () => {
  it('names a statement row by its bank', () => {
    expect(labelOf(row(), 'statement')).toBe('ACME Bank');
  });

  it('leaves the label of a row typed in by hand empty, for the screen to word', () => {
    expect(labelOf(row({ statementId: null, statement: null }), 'statement')).toBe('');
  });

  it('keeps Unknown for a real statement with no bank name', () => {
    expect(labelOf(row({ statement: { bankName: ' ' } }), 'statement')).toBe('Unknown');
  });
});
