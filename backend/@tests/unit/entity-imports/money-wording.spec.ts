import * as nodeFs from 'node:fs';
import { MetalWeightUnit } from '@/entities/investment-holding.entity';
import { brokerRow, readRevolutTrading } from '@/modules/entity-imports/broker/revolut-trading';
import { isUnsupportedFrequency, resolveWording } from '@/modules/entity-imports/money-wording';
import { MetalsTarget } from '@/modules/entity-imports/targets/metals.target';
import { PayablesTarget } from '@/modules/entity-imports/targets/payables.target';
import { SubscriptionsTarget } from '@/modules/entity-imports/targets/subscriptions.target';
import { TransactionsTarget } from '@/modules/entity-imports/targets/transactions.target';
import type { ImportContext } from '@/modules/entity-imports/targets/target.types';

describe('a type column says which way the money went', () => {
  it.each(['CR', 'Deposit', 'Money in', 'Inflow', '+'])('reads "%s" as money in', cell => {
    expect(resolveWording('type', cell)).toBe('income');
  });

  it.each(['DR', 'Withdrawal', 'Money out', 'Outflow', '-'])('reads "%s" as money out', cell => {
    expect(resolveWording('type', cell)).toBe('expense');
  });
});

describe('a bill that is not paid', () => {
  it.each(['not paid', 'Not yet paid', 'partially paid', 'Partly paid', 'to be paid', 'Неоплачен'])(
    'is not imported as paid from "%s"',
    cell => {
      expect(resolveWording('status', cell)).toBe('to_pay');
    },
  );

  it('leaves the paid wordings paid', () => {
    expect(resolveWording('status', 'Paid')).toBe('paid');
  });
});

describe('how often a subscription charges', () => {
  it.each([
    ['biweekly', 'biweekly'],
    ['Every 2 weeks', 'biweekly'],
    ['fortnightly', 'biweekly'],
    ['Semi-annual', 'semiannual'],
    ['semiannually', 'semiannual'],
    ['Half-yearly', 'semiannual'],
    ['weekly', 'weekly'],
    ['annual', 'annual'],
    ['monthly', 'monthly'],
    ['every other week', 'biweekly'],
    ['раз в две недели', 'biweekly'],
    ['every 3 months', 'quarterly'],
    ['every 12 months', 'annual'],
    ['twice a year', 'semiannual'],
    ['каждые полгода', 'semiannual'],
    ['bi-annual', 'semiannual'],
    // A count of units with no "every": the plain lookup read them all as monthly or weekly.
    ['3 months', 'quarterly'],
    ['6 Months', 'semiannual'],
    ['12 months', 'annual'],
    ['2 weeks', 'biweekly'],
    ['Half year', 'semiannual'],
    ['1 month', 'monthly'],
    ['1 year', 'annual'],
    // A count inside the cell is a term, not the period: the plain word decides.
    ['Monthly (12 months contract)', 'monthly'],
    ['yearly, 2 years minimum', 'annual'],
  ])('reads "%s"', (cell, frequency) => {
    expect(resolveWording('subscriptionFrequency', cell)).toBe(frequency);
  });
});

describe('a billing period no plan has a value for', () => {
  it.each(['every 2 months', 'bimonthly', 'every other month', 'semimonthly', 'twice a month', 'every 2 years', 'every 4 weeks', '2 years', '4 weeks', '2 months', '12 weeks', '24 months', 'every 24 months', '1.5 years'])(
    'is unsupported: "%s"',
    cell => expect(isUnsupportedFrequency(cell)).toBe(true),
  );

  it.each(['monthly', 'every month', 'every 3 months', 'every 6 months', 'every 12 months', 'every 2 weeks', 'twice a year', 'yearly', '', '3 months', '12 months', '2 weeks', '1 month', '1 year', 'Monthly (12 months contract)', 'yearly, 2 years minimum', '2 months free then monthly'])(
    'is left alone: "%s"',
    cell => expect(isUnsupportedFrequency(cell)).toBe(false),
  );
});

describe('what a dividend line is', () => {
  it.each(['Dividend tax', 'Dividend withholding tax', 'Withholding tax'])(
    'does not book "%s" as dividend income',
    cell => {
      expect(resolveWording('tradeKind', cell)).toBeNull();
    },
  );

  it('keeps a plain dividend', () => {
    expect(resolveWording('tradeKind', 'Dividend')).toBe('dividend');
    expect(resolveWording('tradeKind', 'Tax exempt dividend')).toBe('dividend');
  });
});

describe('a metal weight', () => {
  const run = async (unit: string) => {
    const saved: Record<string, unknown>[] = [];
    const repos: Record<string, unknown> = {
      BalanceAccount: { findOne: async () => ({ id: 'acc-1' }) },
      InvestmentHolding: {
        create: (lot: Record<string, unknown>) => lot,
        save: async (lot: Record<string, unknown>) => {
          saved.push(lot);
          return { ...lot, id: 'lot-1' };
        },
      },
    };
    const row = ['Gold', 'Bar', '1', '20', unit];
    const fields = ['metal', 'name', 'quantity', 'unitWeight', 'weightUnit'];
    const ctx = {
      workspaceId: 'ws-1',
      userId: 'user-1',
      manager: { getRepository: (entity: { name: string }) => repos[entity.name] },
      currency: 'EUR',
      fileName: 'stack.csv',
      headers: [],
      cell: (cells: string[], field: string) => cells[fields.indexOf(field)] ?? '',
      category: async () => null,
      created: [],
      updated: [],
    } as unknown as ImportContext;
    const [result] = await new MetalsTarget().run([row], ctx, false);
    return { result, saved };
  };

  it('is refused in a unit not known, never taken for troy ounces', async () => {
    const { result, saved } = await run('dwt');

    expect(result.status).toBe('error');
    expect(saved).toHaveLength(0);
  });

  it.each(['', 'oz', 'oz t', 't oz', 'toz', 'tr oz', 'Troy Oz.', 'Unze'])(
    'reads "%s" as troy ounces',
    async unit => {
      expect((await run(unit)).saved[0]).toMatchObject({ weightUnit: MetalWeightUnit.TROY_OUNCE });
    },
  );

  it.each(['milligrams', 'mg', 'мг'])('is refused in "%s", never taken for grams', async unit => {
    expect((await run(unit)).result.status).toBe('error');
  });

  it.each(['kilograms', 'Kilogramm', 'kgs', 'kilogramme', 'Kilogramos', 'килограмма'])('reads "%s" as kilograms, not grams', async unit => {
    expect((await run(unit)).saved[0]).toMatchObject({ weightUnit: MetalWeightUnit.KILOGRAM });
  });
});

describe('Revolut quantities of a thousand and more', () => {
  it('reads a grouped quantity on a trade', () => {
    expect(
      brokerRow('12 Jan 2026 15:02:11 GMT ACMF Trade - Limit 1,200 US$1.10 Buy US$1,320 US$0 US$0'),
    ).toMatchObject({ quantity: 1200, price: 1.1, value: 1320 });
  });

  it('reads a grouped quantity among the holdings', () => {
    const [usd] = readRevolutTrading(
      [
        'USD Portfolio breakdown',
        'ACMX ACME Corp US0000000011 1,200 US$1.10 US$1,320.00 100.00%',
      ].join('\n'),
    );

    expect(usd.holdings[0]).toMatchObject({ quantity: 1200 });
  });
});

describe('what the importers save', () => {
  const run = async (
    target: { run: (rows: string[][], ctx: ImportContext, dry: boolean) => Promise<unknown> },
    fields: string[],
    rows: string[][],
  ) => {
    const saved: Record<string, any>[] = [];
    const repo = {
      find: async () => [],
      findOne: async () => null,
      create: (value: unknown) => value,
      insert: async () => ({}),
      update: async () => ({}),
      save: async (value: any) => {
        saved.push(...[value].flat());
        return Array.isArray(value)
          ? value.map(item => ({ ...item, id: 'id-1' }))
          : { ...value, id: 'id-1' };
      },
    };
    const ctx = {
      workspaceId: 'ws-1',
      userId: 'user-1',
      manager: { query: async () => [], getRepository: () => repo },
      currency: 'EUR',
      fileName: 'sheet.csv',
      categorize: false,
      walletId: null,
      period: null,
      headers: [],
      cell: (cells: string[], field: string) => cells[fields.indexOf(field)] ?? '',
      category: async () => null,
      created: [],
      updated: [],
    } as unknown as ImportContext;
    await target.run(rows, ctx, false);
    return saved;
  };

  it('books a "CR" row of an all-positive sheet as income', async () => {
    vi.spyOn(nodeFs.promises, 'writeFile').mockResolvedValue(undefined);
    const saved = await run(
      new TransactionsTarget(),
      ['date', 'merchant', 'amount', 'type'],
      [['2026-09-01', 'ACME Payroll', '100', 'CR']],
    );

    expect(saved.find(row => row.transactionType)).toMatchObject({ transactionType: 'income' });
  });

  it('leaves a "not paid" bill unpaid', async () => {
    const [saved] = await run(
      new PayablesTarget(),
      ['vendor', 'amount', 'status'],
      [['ACME Power', '40', 'not paid']],
    );

    expect(saved).toMatchObject({ status: 'to_pay', paidAt: null });
  });

  it('files a bill imported as overdue but not past its due date as to pay (#1753)', async () => {
    const saved = await run(
      new PayablesTarget(),
      ['vendor', 'amount', 'status', 'dueDate'],
      [
        ['ACME Power', '40', 'overdue', '2099-01-15'],
        ['ACME Water', '30', 'overdue', ''],
        ['ACME Gas', '20', 'overdue', '2020-01-15'],
      ],
    );

    expect(saved.map(row => [row.vendor, row.status])).toEqual([
      ['ACME Power', 'to_pay'],
      ['ACME Water', 'to_pay'],
      ['ACME Gas', 'overdue'],
    ]);
  });

  it('saves a biweekly subscription as biweekly', async () => {
    const [saved] = await run(
      new SubscriptionsTarget(),
      ['vendorName', 'amount', 'frequency'],
      [['ACME Gym', '20', 'biweekly']],
    );

    expect(saved).toMatchObject({ frequency: 'biweekly' });
  });
});
