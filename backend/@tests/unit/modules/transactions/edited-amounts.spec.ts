import { BadRequestException } from '@nestjs/common';
import type { EntityManager, EntityMetadata } from 'typeorm';
import { describe, expect, it } from 'vitest';
import {
  assignEdit,
  roundEditedAmounts,
} from '../../../../src/modules/transactions/helpers/edited-amounts';

const manager = (currency: string): EntityManager =>
  ({ getRepository: () => ({ findOne: async () => ({ currency }) }) }) as unknown as EntityManager;

const row = (currency: string) => ({
  currency,
  workspaceId: 'ws-1',
  amountForeign: null,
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

describe('assignEdit', () => {
  // currency is NOT NULL, comments is nullable: the shape of the transactions table.
  const metadata = {
    findColumnWithPropertyName: (key: string) =>
      ({ currency: { isNullable: false }, comments: { isNullable: true } })[key],
  } as unknown as EntityMetadata;

  it('leaves a required column alone when the edit sends null, and clears a nullable one', () => {
    const edited = { currency: 'EUR', comments: 'Lunch with Member One' };
    assignEdit(metadata, edited, { currency: null, comments: null });
    expect(edited).toEqual({ currency: 'EUR', comments: null });
  });

  it('writes the values an edit sends', () => {
    const edited = { currency: 'EUR', comments: null as string | null };
    assignEdit(metadata, edited, { currency: 'KWD', comments: 'Fee' });
    expect(edited).toEqual({ currency: 'KWD', comments: 'Fee' });
  });
});

describe('roundEditedAmounts and the amount limit (#1725)', () => {
  const kwd = (amount: number) => ({
    currency: 'KWD',
    workspaceId: 'ws-1',
    amountForeign: null as number | null,
    amountForeignCurrency: null as string | null,
    debit: amount,
    credit: null,
    amount,
  });

  it('leaves a figure the edit sends back unchanged as stored, even past the limit', async () => {
    // Stored before the limit, with more fils than an edit keeps: it must not be re-rounded.
    const stored = 4_200_000_000_000.123;
    const edited = kwd(stored);
    const resent = { amount: stored, debit: stored };
    await roundEditedAmounts(manager('KWD'), edited, resent, kwd(stored));
    expect(edited.amount).toBe(stored);
    expect(edited.debit).toBe(stored);
  });

  it('refuses a changed figure past the limit, and a new currency the figure exceeds', async () => {
    await expect(
      roundEditedAmounts(
        manager('KWD'),
        kwd(1_000_000_000_001),
        { amount: 1_000_000_000_001 },
        kwd(10),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    const euro = { ...kwd(2_000_000_000_000), currency: 'EUR' };
    await expect(
      roundEditedAmounts(manager('KWD'), kwd(2_000_000_000_000), { currency: 'KWD' }, euro),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps a figure at the KWD limit exactly as typed', async () => {
    const limit = 999_999_999_999.999;
    const edited = kwd(limit);
    await roundEditedAmounts(manager('KWD'), edited, { amount: limit }, kwd(10));
    expect(edited.amount).toBe(limit);
  });

  it('checks the foreign amount when only its currency changes', async () => {
    const edited = { ...kwd(10), amountForeign: 300_000_000_000, amountForeignCurrency: 'CLF' };
    const before = { ...kwd(10), amountForeign: 300_000_000_000, amountForeignCurrency: null };
    await expect(
      roundEditedAmounts(manager('KWD'), edited, { amountForeignCurrency: 'CLF' }, before),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
