import { describe, expect, it } from 'vitest';
import type { RecentManualEntry } from '@/app/lib/contracts';
import { recentEntryDraft, recentEntryLabel } from './recent-entry-draft';

const entry: RecentManualEntry = {
  merchant: 'ACME Cleaning',
  description: 'ACME Cleaning',
  amount: '60',
  currency: 'eur',
  categoryId: 'cat-home',
  walletId: 'acc-cash',
};
const cash = { id: 'acc-cash', name: 'Cash', currency: 'EUR', isActive: true };

describe('recentEntryDraft', () => {
  it('fills payee, amount, category and account; the purpose that only repeats the payee is blank', () => {
    expect(recentEntryDraft(entry, new Set(['cat-home']), [cash])).toEqual({
      amount: '60.00',
      currency: 'EUR',
      merchant: 'ACME Cleaning',
      description: '',
      categoryId: 'cat-home',
      taxRateId: '',
      walletId: 'acc-cash',
    });
  });

  it('keeps a real purpose', () => {
    const draft = recentEntryDraft({ ...entry, description: 'Weekly clean' }, new Set(), [cash]);
    expect(draft.description).toBe('Weekly clean');
  });

  it('drops a category the form no longer offers', () => {
    expect(recentEntryDraft(entry, new Set(['other']), [cash]).categoryId).toBe('');
  });

  it('drops an account that is closed or in another currency', () => {
    expect(recentEntryDraft(entry, new Set(), [{ ...cash, isActive: false }]).walletId).toBe(
      undefined,
    );
    expect(recentEntryDraft(entry, new Set(), [{ ...cash, currency: 'USD' }]).walletId).toBe(
      undefined,
    );
  });
});

describe('recentEntryLabel', () => {
  // Intl puts a no-break space before "€" in German and groups French thousands with a narrow one.
  const NBSP = '\u00a0';
  const NNBSP = '\u202f';

  it('names payee, amount and account, the amount written as the app writes money', () => {
    expect(recentEntryLabel(entry, [cash], 'en')).toBe('ACME Cleaning · €60.00 · Cash');
    expect(recentEntryLabel(entry, [cash], 'de')).toBe(`ACME Cleaning · 60,00${NBSP}€ · Cash`);
  });

  it('groups thousands and puts the currency where the locale does (#1744)', () => {
    const big = { ...entry, amount: '1234.56' };
    expect(recentEntryLabel(big, [], 'en')).toBe('ACME Cleaning · €1,234.56');
    expect(recentEntryLabel(big, [], 'de')).toBe(`ACME Cleaning · 1.234,56${NBSP}€`);
    expect(recentEntryLabel(big, [], 'fr')).toBe(`ACME Cleaning · 1${NNBSP}234,56${NBSP}€`);
  });

  it('leaves the account out when there is none to offer', () => {
    expect(recentEntryLabel(entry, [], 'en')).toBe('ACME Cleaning · €60.00');
  });
});
