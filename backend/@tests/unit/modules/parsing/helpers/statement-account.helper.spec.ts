import type { DataSource } from 'typeorm';
import type { Statement } from '@/entities/statement.entity';
import {
  accountFields,
  accountOfStatement,
  takeStatementAccount,
} from '@/modules/parsing/helpers/statement-account.helper';

const account = { id: 'wallet-card', ownerMemberId: 'member-1' };

describe("a row's account on import", () => {
  it("is its statement's account, with that account's owner", () => {
    expect(accountFields(account, {})).toEqual({
      walletId: 'wallet-card',
      ownerMemberId: 'member-1',
    });
  });

  it('keeps the owner a rule named over the one of the account', () => {
    expect(accountFields(account, { ownerMemberId: null })).toEqual({
      walletId: 'wallet-card',
      ownerMemberId: null,
    });
  });

  it("is the account a rule named, which beats the statement's", () => {
    // Nothing to add: the classification already carries the rule's account and its owner.
    expect(accountFields(account, { walletId: 'wallet-cash', ownerMemberId: 'member-2' })).toEqual({});
  });

  it('is nothing for a statement of no account', () => {
    expect(accountFields(null, {})).toEqual({});
  });
});

describe("a statement's share of a file with several accounts", () => {
  const account = (accountNumber: string, warnings?: string[]) => ({
    metadata: {
      accountNumber,
      currency: 'USD',
      dateFrom: new Date('2026-09-01'),
      dateTo: new Date('2026-09-30'),
    },
    transactions: [],
    ...(warnings ? { warnings } : {}),
  });

  it("takes the warnings of its own account, not the other accounts'", () => {
    const parse = () => ({
      ...account('Everyday Account', ['about the first']),
      otherAccounts: [account('Rainy Day Savings', ['about the second'])],
    });
    const upload = { warnings: ['earlier'] };
    takeStatementAccount(parse(), { sourceAccountIndex: null }, upload);
    expect(upload.warnings).toEqual(['earlier', 'about the first']);

    const sibling: { warnings?: string[] } = {};
    takeStatementAccount(parse(), { sourceAccountIndex: 1 }, sibling);
    expect(sibling.warnings).toEqual(['about the second']);
  });
});

describe('data lines of a table (#1381)', () => {
  const parsed = (dataLines?: number) => ({
    metadata: { accountNumber: 'X', currency: 'USD', dateFrom: new Date(), dateTo: new Date() },
    transactions: [],
    ...(dataLines === undefined ? {} : { dataLines }),
  });

  it('keeps how many data lines the file had, zero included', () => {
    const none: { totalLinesProcessed?: number } = {};
    takeStatementAccount(parsed(0), { sourceAccountIndex: null }, none);
    expect(none.totalLinesProcessed).toBe(0);

    const two: { totalLinesProcessed?: number } = {};
    takeStatementAccount(parsed(2), { sourceAccountIndex: null }, two);
    expect(two.totalLinesProcessed).toBe(2);

    const pdf: { totalLinesProcessed?: number } = {};
    takeStatementAccount(parsed(), { sourceAccountIndex: null }, pdf);
    expect(pdf).not.toHaveProperty('totalLinesProcessed');
  });
});

describe('a statement in another currency than its account (#675)', () => {
  const uploadedTo = (accountCurrency: string) =>
    ({
      getRepository: () => ({
        findOne: async () => ({ id: 'wallet-eur', ownerMemberId: 'member-1', currency: accountCurrency }),
      }),
    }) as unknown as DataSource;
  const statement = (currency: string) =>
    ({
      walletId: 'wallet-eur',
      workspaceId: 'workspace-1',
      currency,
      parsingDetails: { warnings: [] as string[] },
    }) as unknown as Statement;

  it('warns, naming both currencies, and keeps the account', async () => {
    const stated = statement('USD');
    const log = vi.fn();
    const account = await accountOfStatement(uploadedTo('EUR'), stated, log);

    expect(account?.id).toBe('wallet-eur');
    expect(stated.parsingDetails?.warnings).toEqual([
      expect.stringMatching(/statement is in USD, but its account is in EUR/),
    ]);
    expect(log).toHaveBeenCalledWith('warn', expect.stringContaining('USD'));
  });

  it('says nothing when the currencies agree, whatever their case', async () => {
    const stated = statement('eur');
    await accountOfStatement(uploadedTo('EUR'), stated, vi.fn());
    expect(stated.parsingDetails?.warnings).toEqual([]);
  });
});
