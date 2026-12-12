import { describe, expect, it } from 'vitest';
import { formatStatementAmount } from './statement-state';

describe('the amount of a statement in several currencies', () => {
  it('is a dash, not zero', () => {
    const statement = { currency: 'EUR', status: 'completed', totalDebit: null, totalCredit: null };

    expect(formatStatementAmount(statement as never)).toBe('—');
  });
});
