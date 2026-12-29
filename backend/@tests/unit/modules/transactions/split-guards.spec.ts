import { assertSplittable } from '@/modules/transactions/helpers/split-guards';

const row = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'tx-1',
    amount: '1000.00',
    debit: '1000.00',
    credit: null,
    splitGroupId: null,
    transferPairKind: null,
    transferPairId: null,
    investmentAccountId: null,
    reimbursementOfId: null,
    isDuplicate: false,
    isPending: false,
    taxLocked: false,
    isPrivate: false,
    ownerMemberId: null,
    ...overrides,
  }) as never;

const parts = { parts: [{ amount: 600 }, { amount: 400 }] } as never;

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as { getResponse(): { code: string } }).getResponse().code;
  }
  return null;
};

describe('assertSplittable', () => {
  it.each([
    ['a transfer between own accounts', { transferPairId: 'tx-2', transferPairKind: 'transfer' }],
    ['a move into an investment account', { investmentAccountId: 'inv-1' }],
    ['a reimbursement of an expense', { reimbursementOfId: 'tx-3' }],
  ])('refuses %s: its parts would count as spending', (_label, linked) => {
    expect(codeOf(() => assertSplittable(row(linked), parts, null))).toBe('TRANSACTION_SPLIT_LINKED');
  });

  it('lets an ordinary row through', () => {
    expect(codeOf(() => assertSplittable(row(), parts, null))).toBeNull();
  });

  describe("a part in the row's own minor units, up to fifteen digits (#2138)", () => {
    const issues = (fn: () => unknown) => {
      try {
        fn();
      } catch (error) {
        return JSON.stringify((error as { getResponse(): unknown }).getResponse());
      }
      return null;
    };
    const splitOf = (total: string, first: number, currency: string) =>
      assertSplittable(
        row({ amount: total, debit: total, currency }),
        { parts: [{ amount: first }, { amount: 1 }] } as never,
        null,
        currency,
      );

    it.each([
      ['2205042116994.36', 2205042116993.36, 'EUR'],
      ['558062387892.889', 558062387891.889, 'KWD'],
      ['13.3456', 12.3456, 'CLF'],
      ['100000000000.9999', 99999999999.9999, 'UYW'],
    ])('lets a split of %s into %s and 1 %s through', (total, first, currency) => {
      expect(issues(() => splitOf(total, first, currency))).toBeNull();
    });

    it.each([
      ['13.345', 12.345, 'EUR', 'EUR takes at most 2 decimal places'],
      ['13.3456', 12.3456, 'KWD', 'KWD takes at most 3 decimal places'],
      ['1501.5', 1500.5, 'JPY', 'JPY takes at most 0 decimal places'],
    ])('refuses a split of %s into %s and 1 %s', (total, first, currency, message) => {
      expect(issues(() => splitOf(total, first, currency))).toContain(message);
    });
  });
});

