import type { Repository } from 'typeorm';
import type { Payable } from '@/entities/payable.entity';
import { PayableStatus } from '@/entities/payable.entity';
import { dueRows } from '@/modules/subscriptions/subscription-due-rows';

const FROM = new Date(2026, 11, 1); // 1 Dec 2026
const AMOUNT = 1000;
const PAID = 400;

const bill = (overrides: Partial<Payable>): Payable =>
  ({
    id: 'bill-1',
    workspaceId: 'ws-1',
    vendor: 'ACME Store',
    amount: AMOUNT,
    paidAmount: 0,
    currency: 'USD',
    dueDate: '2026-12-15',
    status: PayableStatus.TO_PAY,
    ...overrides,
  }) as unknown as Payable;

/** A repository whose `find` honours the `status: In([...])` filter the way Postgres would. */
const repositoryOf = (rows: Payable[]) =>
  ({
    find: async ({ where }: { where: { status: { value: PayableStatus[] } } }) =>
      rows.filter(row => where.status.value.includes(row.status)),
  }) as unknown as Repository<Payable>;

const rowsFor = (rows: Payable[]) =>
  dueRows({ payables: repositoryOf(rows) }, 'ws-1', FROM, 2, async amount => amount);

describe('dueRows', () => {
  it('counts a partly paid bill at what is still owed', async () => {
    const rows = await rowsFor([
      bill({ status: PayableStatus.PARTIALLY_PAID, paidAmount: PAID }),
    ]);

    expect(rows).toEqual([
      expect.objectContaining({ subscriptionId: 'bill-1', amounts: [AMOUNT - PAID, 0] }),
    ]);
  });

  it('counts an open bill with a payment on it at what is still owed', async () => {
    const rows = await rowsFor([bill({ status: PayableStatus.OVERDUE, paidAmount: PAID })]);

    expect(rows[0].amounts).toEqual([AMOUNT - PAID, 0]);
  });

  it('leaves out a bill with nothing left to pay', async () => {
    const rows = await rowsFor([
      bill({ status: PayableStatus.PARTIALLY_PAID, paidAmount: AMOUNT }),
    ]);

    expect(rows).toEqual([]);
  });

  it('keeps an unpaid bill at its full amount', async () => {
    const rows = await rowsFor([bill({})]);

    expect(rows[0].amounts).toEqual([AMOUNT, 0]);
  });
});
