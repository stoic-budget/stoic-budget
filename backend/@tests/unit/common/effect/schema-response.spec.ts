import { InternalServerErrorException } from '@nestjs/common';
import { Schema, SchemaAST } from 'effect';
import { lastValueFrom, of } from 'rxjs';
import {
  ContractResponseInterceptor,
  projectToContract,
} from '@/common/effect/schema-response';
import { TransactionListPage } from '@/contracts';

const Person = Schema.Struct({ id: Schema.String, name: Schema.String });
const Row = Schema.Struct({
  id: Schema.String,
  createdAt: Schema.String,
  owner: Schema.NullOr(Person),
  tags: Schema.Array(Schema.Struct({ id: Schema.String })),
  meta: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  kind: Schema.Union([
    Schema.Struct({ type: Schema.Literal('a'), a: Schema.Number }),
    Schema.Struct({ type: Schema.Literal('b'), b: Schema.Number }),
  ]),
});
const project = (value: unknown) => projectToContract(SchemaAST.toEncoded(Row.ast), value);

describe('projectToContract', () => {
  it('keeps only declared keys at every depth, records whole', () => {
    expect(
      project({
        id: 'r1',
        createdAt: '2026-10-13T00:00:00.000Z',
        filePath: '/app/uploads/x.pdf',
        owner: { id: 'u1', name: 'Ann', telegramId: 'g', tokenVersion: 3 },
        tags: [{ id: 't1', userId: 'u2' }],
        meta: { anything: { deep: true } },
        kind: { type: 'a', a: 1, secret: 'x' },
      }),
    ).toEqual({
      id: 'r1',
      createdAt: '2026-10-13T00:00:00.000Z',
      owner: { id: 'u1', name: 'Ann' },
      tags: [{ id: 't1' }],
      meta: { anything: { deep: true } },
      kind: { type: 'a', a: 1 },
    });
  });

  it('keeps the keys any member of a union of arrays declares', () => {
    const Lists = Schema.Union([
      Schema.Array(Schema.Struct({ id: Schema.String })),
      Schema.Array(Schema.Struct({ id: Schema.String, month: Schema.String })),
    ]);
    expect(
      projectToContract(SchemaAST.toEncoded(Lists.ast), [{ id: 'g1', month: '2026-10', ownerId: 'u1' }]),
    ).toEqual([{ id: 'g1', month: '2026-10' }]);
  });

  it('lets opaque values through whole', () => {
    const Loose = Schema.Struct({ data: Schema.Unknown });
    expect(projectToContract(SchemaAST.toEncoded(Loose.ast), { data: { any: { thing: 1 } }, x: 1 })).toEqual({
      data: { any: { thing: 1 } },
    });
  });

  it('never fails: a drifted value still loses its undeclared keys', () => {
    expect(project({ id: 7, owner: 'not an object', extra: 1 })).toEqual({ id: 7, owner: 'not an object' });
  });
});

describe('ContractResponseInterceptor', () => {
  const context = {
    getClass: () => ({ name: 'TestController' }),
    getHandler: () => ({ name: 'list' }),
  } as never;
  const answer = (value: unknown) =>
    lastValueFrom(new ContractResponseInterceptor(Row).intercept(context, { handle: () => of(value) }));

  it('sends the serialized, projected answer', async () => {
    await expect(
      answer({
        id: 'r1',
        createdAt: new Date('2026-10-13T00:00:00.000Z'),
        owner: null,
        tags: [],
        kind: { type: 'b', b: 2 },
        fileHash: 'deadbeef',
      }),
    ).resolves.toEqual({
      id: 'r1',
      createdAt: '2026-10-13T00:00:00.000Z',
      owner: null,
      tags: [],
      kind: { type: 'b', b: 2 },
    });
  });

  it('fails loudly outside production when the answer drifts', async () => {
    await expect(answer({ id: 'r1' })).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('in production logs the drift and still sends only declared keys', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(answer({ id: 'r1', filePath: '/x' })).resolves.toEqual({ id: 'r1' });
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});

describe('a currency named without the day its rate is missing from', () => {
  const Total = Schema.Struct({
    missingRates: Schema.Array(Schema.String),
    missing: Schema.optional(
      Schema.Array(Schema.Struct({ currency: Schema.String, firstDay: Schema.String })),
    ),
  });
  const context = {
    getClass: () => ({ name: 'TestController' }),
    getHandler: () => ({ name: 'total' }),
  } as never;
  const answer = (value: unknown) =>
    lastValueFrom(new ContractResponseInterceptor(Total).intercept(context, { handle: () => of(value) }));

  it('is a contract drift, though the answer decodes', async () => {
    await expect(answer({ missingRates: ['USD'] })).rejects.toMatchObject({
      response: { code: 'CONTRACT_RESPONSE_DRIFT', params: { issues: '.missingRates: no day for USD' } },
    });
  });

  it('passes once the day is named', async () => {
    const dated = { missingRates: ['USD'], missing: [{ currency: 'USD', firstDay: '2026-03-10' }] };
    await expect(answer(dated)).resolves.toEqual(dated);
  });
});

/** A stored row as the list query loads it, before the answer is cut to its contract. */
const transactionRow = {
  id: 'tx-1',
  statementId: null,
  cryptoWalletId: null,
  transactionDate: '2026-02-01',
  transactionType: 'expense',
  isVerified: true,
  documentNumber: null,
  counterpartyName: 'ACME Store',
  counterpartyBin: null,
  counterpartyAccount: null,
  counterpartyBank: null,
  paymentPurpose: 'Purchase',
  debit: '40.00',
  credit: null,
  currency: 'USD',
  exchangeRate: null,
  amountForeign: null,
  categoryId: null,
  branchId: null,
  walletId: null,
  article: null,
  comments: null,
  category: null,
  branch: null,
  wallet: null,
  amount: '-40.00',
  ownerMemberId: null,
  isPrivate: false,
  privateCategoryId: null,
  excludedFromBudgets: false,
  isPending: false,
  transferPairId: null,
  transferPairSource: null,
  transferPairKind: null,
  reimbursementOfId: null,
  createdAt: '2026-02-01T00:00:00.000Z',
  updatedAt: '2026-02-01T00:00:00.000Z',
};

describe('GET /transactions answer', () => {
  it('keeps the duplicate flag and the loan payment link, so the browser can leave such rows out', () => {
    const row = {
      ...transactionRow,
      isDuplicate: true,
      loanInterestOfId: 'payment-1',
      reimbursementOf: null,
      workspaceId: 'ws-1',
    };
    const projected = projectToContract(SchemaAST.toEncoded(TransactionListPage.ast), {
      data: [row],
      items: [row],
      total: 1,
      page: 1,
      limit: 50,
    }) as { data: Record<string, unknown>[]; items: Record<string, unknown>[] };

    for (const listed of [projected.data[0], projected.items[0]]) {
      expect(listed.isDuplicate).toBe(true);
      expect(listed.loanInterestOfId).toBe('payment-1');
      expect(listed).not.toHaveProperty('workspaceId');
    }
  });
});
