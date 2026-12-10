import { labelOf } from '../../../../src/modules/reports/top-leaderboard.report';
import { sourceChannelOf } from '../../../../src/modules/reports/top-leaderboard.util';

const row = (over: Record<string, unknown> = {}) => ({ statementId: 'doc-1', statement: { bankName: 'ACME Bank' }, ...over }) as never;

describe('top leaderboard labels', () => {
  it('names a statement row by its bank', () => {
    expect(labelOf(row(), 'statement')).toBe('ACME Bank');
  });

  it('leaves the label of a row typed in by hand empty, for the screen to word', () => {
    expect(labelOf(row({ statementId: null, statement: null }), 'statement')).toBe('');
  });

  const typed = (attachments: number) => ({
    detectedBy: 'manual-expense',
    importPreview: { attachments },
  });
  const channel = (parsingDetails: object) =>
    sourceChannelOf({ cryptoWalletId: null, fileType: 'csv', parsingDetails });

  it('treats the statement made for a typed row as typed, not as a bank called "other"', () => {
    const statement = { bankName: 'other', parsingDetails: typed(0) };
    expect(labelOf(row({ statement }), 'statement')).toBe('');
    expect(channel(typed(0))).toBe('manual');
    // A file attached to it is a receipt; the row is still headed as typed.
    expect(channel(typed(1))).toBe('receipt');
  });

  it('leaves an uploaded receipt as it was', () => {
    const statement = { bankName: 'other', parsingDetails: { detectedBy: 'receipt-scan' } };
    expect(labelOf(row({ statement }), 'statement')).toBe('other');
    expect(channel(statement.parsingDetails)).toBe('receipt');
  });

  it('keeps Unknown for a real statement with no bank name', () => {
    expect(labelOf(row({ statement: { bankName: ' ' } }), 'statement')).toBe('Unknown');
  });
});
