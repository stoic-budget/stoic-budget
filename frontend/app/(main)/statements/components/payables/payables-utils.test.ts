import { describe, expect, it, vi } from 'vitest';
import { buildPayablesListParams, formatPayableDate, isPayableOverdue, DEFAULT_PAYABLES_FILTERS, filtersFromSearchParams, statusOf } from './payables-utils';
import type { Payable } from '@/app/lib/payables-api';

describe('payables-utils', () => {
  it('builds list params with sort and optional pagination', () => {
    const params = buildPayablesListParams(
      {
        search: 'acme',
        status: 'to_pay',
        source: 'manual',
        dueDateFrom: '2026-03-01',
        dueDateTo: '2026-03-31',
        tagId: 'tag-1',
        sort: 'amountDesc',
      },
      { page: 2, limit: 50 },
    );

    expect(params).toEqual({
      page: 2,
      limit: 50,
      search: 'acme',
      status: 'to_pay',
      source: 'manual',
      dueDateFrom: '2026-03-01',
      dueDateTo: '2026-03-31',
      tagId: 'tag-1',
      sort: 'amountDesc',
    });

    expect(
      buildPayablesListParams({
        search: '',
        status: 'all',
        source: 'all',
        dueDateFrom: '',
        dueDateTo: '',
        tagId: '',
        sort: 'dueDateAsc',
      }),
    ).toEqual({
      search: undefined,
      status: undefined,
      source: undefined,
      dueDateFrom: undefined,
      dueDateTo: undefined,
      tagId: undefined,
      sort: 'dueDateAsc',
    });
  });

  it('formats date-only values without timezone shift', () => {
    const formatted = formatPayableDate('2026-03-28', 'en');
    // С edb838aa даты идут через formatStoredDate: месяц словом («Mar 28, 2026»).
    expect(formatted).toContain('Mar');
    expect(formatted).toContain('28');
    expect(formatted).not.toContain('27');
  });

  it('calculates overdue status from stable local dates', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 15, 12, 0, 0));

    expect(isPayableOverdue({ status: 'to_pay', dueDate: '2026-03-14' })).toBe(true);
    expect(isPayableOverdue({ status: 'to_pay', dueDate: '2026-03-15' })).toBe(false);
    expect(isPayableOverdue({ status: 'archived', dueDate: '2026-03-14' })).toBe(false);

    vi.useRealTimers();
  });
});

describe('statusOf', () => {
  const bill = (fields: Partial<Payable>) =>
    ({ status: 'to_pay', dueDate: '2026-03-20', paidAmount: '0.00', skippedAt: null, ...fields }) as Payable;

  // Every row reads under the one status the Status filter files it under (#1753).
  it('reads a bill stored as overdue but not past its due date as open again', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 15, 12, 0, 0));

    expect(statusOf(bill({ status: 'overdue' }))).toEqual({ overdue: false, key: 'to_pay', tone: 'neutral' });
    expect(statusOf(bill({ status: 'overdue', dueDate: null }))).toMatchObject({ key: 'to_pay' });
    expect(statusOf(bill({ status: 'overdue', paidAmount: '40.00' }))).toEqual({
      overdue: false,
      key: 'partially_paid',
      tone: 'partial',
    });
    expect(statusOf(bill({ status: 'overdue', dueDate: '2026-03-14' }))).toEqual({
      overdue: true,
      key: 'overdue',
      tone: 'overdue',
    });
    expect(statusOf(bill({ status: 'partially_paid', dueDate: '2026-03-14' }))).toMatchObject({ key: 'overdue' });
    expect(statusOf(bill({ status: 'paid', dueDate: '2026-03-14' }))).toEqual({ overdue: false, key: 'paid', tone: 'done' });

    vi.useRealTimers();
  });
});

describe('filtersFromSearchParams', () => {
  it('takes a known status and source from the address', () => {
    expect(
      filtersFromSearchParams(new URLSearchParams('status=overdue&source=invoice')),
    ).toEqual({ ...DEFAULT_PAYABLES_FILTERS, status: 'overdue', source: 'invoice' });
  });

  it('ignores values it does not know, and a missing address', () => {
    expect(filtersFromSearchParams(new URLSearchParams('status=nonsense&source=x'))).toEqual(
      DEFAULT_PAYABLES_FILTERS,
    );
    expect(filtersFromSearchParams(null)).toEqual(DEFAULT_PAYABLES_FILTERS);
  });
});
