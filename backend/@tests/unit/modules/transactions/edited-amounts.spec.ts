import type { EntityManager } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { roundEditedAmounts } from '../../../../src/modules/transactions/helpers/edited-amounts';

const manager = (currency: string): EntityManager =>
  ({ getRepository: () => ({ findOne: async () => ({ currency }) }) }) as unknown as EntityManager;

const row = (currency: string) => ({
  currency,
  workspaceId: 'ws-1',
  amountForeignCurrency: null,
  debit: 3.345,
  credit: 0,
  amount: 3.345,
});

describe('roundEditedAmounts', () => {
  it('keeps the fils of a row with no code in a three-decimal workspace', async () => {
    const edited = row('');
    await roundEditedAmounts(manager('KWD'), edited, { debit: 3.345 });
    expect(edited.debit).toBe(3.345);
  });

  it('rounds to cents in a two-decimal workspace', async () => {
    const edited = row('');
    await roundEditedAmounts(manager('EUR'), edited, { debit: 3.345 });
    expect(edited.debit).toBe(3.35);
  });

  it('uses the row own code when it has one', async () => {
    const edited = row('KWD');
    await roundEditedAmounts(manager('EUR'), edited, { debit: 3.345 });
    expect(edited.debit).toBe(3.345);
  });
});
