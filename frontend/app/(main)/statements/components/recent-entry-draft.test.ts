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
  it('names payee, amount and account', () => {
    expect(recentEntryLabel(entry, [cash])).toBe('ACME Cleaning · 60.00 EUR · Cash');
  });

  it('leaves the account out when there is none to offer', () => {
    expect(recentEntryLabel(entry, [])).toBe('ACME Cleaning · 60.00 EUR');
  });
});
