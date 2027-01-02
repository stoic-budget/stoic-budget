import {
  completeMetadata,
  statementCurrency,
} from '@/modules/parsing/helpers/statement-complete-metadata.helper';
import type { ParsedStatement } from '@/modules/parsing/interfaces/parsed-statement.interface';

const parsed = (currency?: string) =>
  ({ metadata: { accountNumber: '', currency }, transactions: [] }) as unknown as ParsedStatement;

describe('a statement currency the file never printed (#1574)', () => {
  it('is marked as a guess and falls back to the workspace currency', () => {
    const done = completeMetadata(parsed(), [], 'EUR');

    expect(done).toMatchObject({ currency: 'EUR', currencyAssumed: true });
    expect(statementCurrency.details(done)).toEqual({ currency: 'EUR', currencyAssumed: true });
  });

  it('is not marked when a row stated its own currency', () => {
    const rows = [{ currencyAssumed: true }, {}] as never;

    expect(completeMetadata(parsed(), rows, 'EUR').currencyAssumed).toBe(false);
  });

  it('marks only the rows that took the fallback', () => {
    expect(statementCurrency.ofRow({}, 'EUR')).toEqual({ currency: 'EUR', currencyAssumed: true });
    expect(statementCurrency.ofRow({ currency: 'USD' }, 'USD')).toEqual({ currency: 'USD' });
  });

  it('takes text read in place of a code for no currency (#1769)', () => {
    expect(statementCurrency.ofRow({ currency: 'AHLUNG ACME STORE' }, 'EUR')).toEqual({
      currency: 'EUR',
      currencyAssumed: true,
    });
    // Digits alone are a figure, not a code.
    expect(statementCurrency.ofRow({ currency: '900' }, 'EUR')).toEqual({
      currency: 'EUR',
      currencyAssumed: true,
    });
    expect(statementCurrency.ofRow({ currency: ' gbp ' }, 'EUR')).toEqual({ currency: 'GBP' });
    // A code with no rate stays itself, so a total names it instead of counting it as EUR.
    expect(statementCurrency.ofRow({ currency: 'USDT' }, 'EUR')).toEqual({ currency: 'USDT' });
  });

  it('is not marked when the file states it, even when it matches the workspace', () => {
    const done = completeMetadata(parsed('USD'), [], 'USD');

    expect(done.currencyAssumed).toBe(false);
    expect(statementCurrency.details(done)).toEqual({ currency: 'USD' });
  });
});
