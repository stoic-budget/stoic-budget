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

  it('is not marked when the file states it, even when it matches the workspace', () => {
    const done = completeMetadata(parsed('USD'), [], 'USD');

    expect(done.currencyAssumed).toBe(false);
    expect(statementCurrency.details(done)).toEqual({ currency: 'USD' });
  });
});
