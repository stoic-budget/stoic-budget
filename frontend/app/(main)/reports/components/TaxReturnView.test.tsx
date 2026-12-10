// @vitest-environment jsdom
import { renderWithQuery } from '@/app/test/query-wrapper';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();

vi.mock('@/app/lib/api', () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    put: (...args: unknown[]) => put(...args),
  },
}));

import { TaxReturnView } from './TaxReturnView';
import { APP_NAME } from '@/app/lib/brand';
import { returnRecord, TOTALS, vatFiling } from './tax-return-view.fixtures';

function mockApi({
  status = 'draft' as 'draft' | 'filed',
  totals = TOTALS,
  threshold = null as unknown,
  filing = vatFiling(null) as unknown,
  deadlines = [] as unknown[],
  record = {} as Partial<ReturnType<typeof returnRecord>>,
} = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === '/tax/settings/vat-filing') {
      return { data: filing };
    }
    if (url === '/tax/deadlines') {
      return { data: deadlines };
    }
    if (url.startsWith('/tax/returns/period')) {
      return { data: { ...returnRecord(status), ...record } };
    }
    if (url.startsWith('/tax/returns/preview')) {
      return { data: totals };
    }
    if (url === '/tax/settings/threshold') {
      return { data: threshold };
    }
    throw new Error(`unexpected ${url}`);
  });
}

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));

describe('TaxReturnView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    post.mockResolvedValue({ data: {} });
    put.mockResolvedValue({ data: [] });
  });

  it('shows the three headline figures', async () => {
    mockApi();
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText('Output tax')).toBeInTheDocument();
    expect(screen.getByText('Input tax')).toBeInTheDocument();
    expect(screen.getByText('Payable')).toBeInTheDocument();
  });

  it('labels a negative net as reclaimable rather than owed', async () => {
    mockApi({ totals: { ...TOTALS, netPayable: -300 } });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText('Reclaimable')).toBeInTheDocument();
    expect(screen.queryByText('Payable')).not.toBeInTheDocument();
  });

  it('lists the transactions behind the figures', async () => {
    mockApi();
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText('ACME Store')).toBeInTheDocument();
    // A reverse-charge line is named as such, since it appears on both sides.
    expect(screen.getByText('Reverse charge')).toBeInTheDocument();
  });

  it('lists a row paying invoices at several rates once per rate, told apart by the rate', async () => {
    const part = (ratePercent: number, tax: number) => ({
      transactionId: 'mixed',
      date: '2026-02-12',
      counterparty: 'Client One GmbH',
      direction: 'output' as const,
      currency: 'KZT',
      taxAmount: tax,
      netAmount: 100,
      ratePercent,
      exchangeRate: 1,
      taxAmountConverted: tax,
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ totals: { ...TOTALS, lines: [part(19, 19), part(7, 7)] } });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText('Client One GmbH · 19 %')).toBeInTheDocument();
    expect(screen.getByText('Client One GmbH · 7 %')).toBeInTheDocument();
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    errors.mockRestore();
  });

  it('files the period and reloads', async () => {
    mockApi();
    renderWithQuery(<TaxReturnView />);

    await userEvent.click(await screen.findByRole('button', { name: 'File and lock' }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/tax/returns/file', {
        periodStart: expect.any(String),
        periodEnd: expect.any(String),
      }),
    );
  });

  it('asks before filing while rows wait in Review, and files nothing when declined', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    mockApi({ totals: { ...TOTALS, awaitingReview: 2 } });
    renderWithQuery(<TaxReturnView />);

    await userEvent.click(await screen.findByRole('button', { name: 'File and lock' }));

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('waiting in Review: 2'));
    expect(post).not.toHaveBeenCalledWith('/tax/returns/file', expect.anything());
    confirm.mockRestore();
  });

  it('says how many rows of the period have no category, so no tax (#669)', async () => {
    mockApi({ totals: { ...TOTALS, uncategorized: 4 } });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/with no category: 4/)).toBeTruthy();
  });

  it("says how many invoice payments in another currency still lack the invoice's VAT", async () => {
    mockApi({ totals: { ...TOTALS, invoiceVatPending: 2 } });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/Invoice payments in another currency: 2\./)).toBeInTheDocument();
  });

  it('says nothing about categories when every row has one', async () => {
    mockApi({ totals: { ...TOTALS, uncategorized: 0 } });
    renderWithQuery(<TaxReturnView />);

    await screen.findByRole('button', { name: 'File and lock' });
    expect(screen.queryByText(/with no category/)).toBeNull();
  });

  it('offers reopening once filed, and says the rows are locked', async () => {
    mockApi({ status: 'filed' });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByRole('button', { name: 'Reopen period' })).toBeInTheDocument();
    expect(screen.getByText(/transactions behind it are locked/)).toBeInTheDocument();
  });

  it('lists the rows the filed return lacks, one sentence per reason (#669)', async () => {
    const late = {
      transactionId: 'late-1',
      reason: 'confirmed_late' as const,
      date: '2026-02-12',
      counterparty: 'ACME Store - Wireless Buds',
      taxAmount: 19,
      currency: 'EUR',
      confirmedAt: '2026-04-20T09:00:00.000Z',
    };
    const noRate = {
      ...late,
      transactionId: 'usd-1',
      reason: 'no_rate' as const,
      counterparty: 'ACME Imports',
      currency: 'USD',
      confirmedAt: '2026-01-05T09:00:00.000Z',
    };
    const movedIn = {
      ...late,
      transactionId: 'moved-1',
      reason: 'changed_late' as const,
      counterparty: 'ACME Supplies',
      confirmedAt: '2026-01-07T09:00:00.000Z',
    };
    mockApi({
      status: 'filed',
      record: { notInFiledReturn: [late, { ...late, transactionId: 'late-2' }, movedIn, noRate] },
    });
    renderWithQuery(<TaxReturnView />);

    expect(
      await screen.findByText(
        /confirmed after this return was filed: 2\..*reopen the period and file it again/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/their day had no exchange rate: 1\./)).toBeInTheDocument();
    expect(
      screen.getByText(/moved into this period or taxed after this return was filed: 1\./),
    ).toBeInTheDocument();
    expect(screen.queryByText('2026-04-20')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Show them' }));

    expect(screen.getAllByText('ACME Store - Wireless Buds')).toHaveLength(2);
    expect(screen.getAllByText('2026-04-20')).toHaveLength(2);
    // The row the return left out says why, not when it was confirmed.
    expect(screen.getByText('ACME Imports').closest('tr')?.textContent).toMatch(/no exchange rate$/);
  });

  it("shows the confirm day in the reader's own time zone, and a dash when unknown", async () => {
    const zone = process.env.TZ;
    process.env.TZ = 'Asia/Almaty';
    try {
      const row = {
        transactionId: 'late-1',
        reason: 'confirmed_late' as const,
        date: '2026-02-12',
        counterparty: 'ACME Store - Wireless Buds',
        taxAmount: 19,
        currency: 'EUR',
        // 22:00 UTC is already the next day in Almaty (UTC+5).
        confirmedAt: '2026-04-20T22:00:00.000Z',
      };
      mockApi({
        status: 'filed',
        record: { notInFiledReturn: [row, { ...row, transactionId: 'old', confirmedAt: null }] },
      });
      renderWithQuery(<TaxReturnView />);

      await userEvent.click(await screen.findByRole('button', { name: 'Show them' }));

      expect(screen.getByText('2026-04-21')).toBeInTheDocument();
      expect(screen.queryByText('2026-04-20')).toBeNull();
      const rows = screen.getAllByText('ACME Store - Wireless Buds').map(cell => cell.closest('tr'));
      expect(rows[1]?.textContent).toMatch(/—$/);
    } finally {
      process.env.TZ = zone;
    }
  });

  it('says nothing more when no row was confirmed after filing', async () => {
    mockApi({ status: 'filed', record: { notInFiledReturn: [] } });
    renderWithQuery(<TaxReturnView />);

    await screen.findByRole('button', { name: 'Reopen period' });
    expect(screen.queryByText(/after this return was filed|no exchange rate/)).toBeNull();
  });

  it('reopens the period', async () => {
    mockApi({ status: 'filed' });
    renderWithQuery(<TaxReturnView />);

    await userEvent.click(await screen.findByRole('button', { name: 'Reopen period' }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/tax/returns/reopen', expect.any(Object)),
    );
  });

  it('points at the missing setup step when the return cannot be built', async () => {
    get.mockRejectedValue(new Error('no jurisdiction'));
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/tax jurisdiction/)).toBeInTheDocument();
  });

  it('shows the threshold gauge only when there is a threshold', async () => {
    mockApi({
      threshold: {
        threshold: 90000,
        turnover: 72000,
        currency: 'GBP',
        percentUsed: 80,
        periodStart: '2025-06-16',
        periodEnd: '2026-06-15',
        window: 'r2026-06-15',
        missingRateCurrencies: [],
        missing: [],
      },
    });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText('Registration threshold')).toBeInTheDocument();
    // The percent is its own element (hidden in privacy mode), the sign beside it.
    expect(
      screen.getByText((_, element) => element?.tagName === 'P' && /80%/.test(element.textContent ?? '')),
    ).toBeInTheDocument();
  });

  it('omits the gauge when the jurisdiction publishes none', async () => {
    mockApi({
      threshold: {
        threshold: null,
        turnover: 0,
        currency: 'KZT',
        percentUsed: 0,
        periodStart: '2026-01-01',
        periodEnd: '2026-12-31',
        window: '2026',
        missingRateCurrencies: [],
        missing: [],
      },
    });
    renderWithQuery(<TaxReturnView />);

    await screen.findByText('Output tax');
    expect(screen.queryByText('Registration threshold')).not.toBeInTheDocument();
  });

  it('says so when nothing in the period was taxed', async () => {
    mockApi({ totals: { ...TOTALS, lines: [] } });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/No taxed transactions/)).toBeInTheDocument();
  });

  it('warns when rows were left out for want of an exchange rate', async () => {
    mockApi({
      totals: {
        ...TOTALS,
        missingRates: [
          { transactionId: 'c', date: '2026-02-12', currency: 'USD', counterparty: 'ACME Store' },
          { transactionId: 'd', date: '2026-02-13', currency: 'USD', counterparty: 'ACME Store' },
        ],
      },
    });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/without an exchange rate for their date: 2 \(USD\)/)).toBeInTheDocument();
  });

  it('warns that rows still waiting in Review are not in the return', async () => {
    mockApi({ totals: { ...TOTALS, awaitingReview: 3 } });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/still waiting in Review: 3/)).toBeInTheDocument();
  });

  it("shows the server's reason when filing is refused", async () => {
    mockApi();
    post.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          error: {
            code: 'TAX_RETURN_MISSING_RATES',
            message: '2 transactions in USD have no exchange rate for their date. Add the rates before filing.',
            params: { count: 2, currencies: 'USD' },
          },
        },
      },
    });
    renderWithQuery(<TaxReturnView />);

    await userEvent.click(await screen.findByRole('button', { name: /File and lock/i }));

    expect(await screen.findByText(/Add the rates before filing/)).toBeInTheDocument();
  });

  it('offers months to a monthly filer', async () => {
    mockApi({ filing: vatFiling('monthly') });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByRole('button', { name: 'Last month' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Last quarter' })).not.toBeInTheDocument();
  });

  it('shows the return that is due and opens its period', async () => {
    mockApi({
      deadlines: [
        {
          kind: 'vat_return',
          periodStart: '2026-07-01',
          periodEnd: '2026-09-30',
          dueDate: '2026-10-12',
          daysLeft: 2,
          done: false,
          filedElsewhere: false,
          returnName: 'Umsatzsteuer-Voranmeldung',
          basis: 'statute',
          checkedAt: '2026-10-10',
        },
        {
          kind: 'vat_return',
          periodStart: '2026-04-01',
          periodEnd: '2026-06-30',
          dueDate: '2026-07-10',
          daysLeft: -92,
          done: false,
          filedElsewhere: false,
          returnName: 'Umsatzsteuer-Voranmeldung',
          basis: 'statute',
          checkedAt: '2026-07-01',
        },
      ],
    });
    renderWithQuery(<TaxReturnView />);

    const banners = await screen.findByTestId('vat-deadlines');
    // A return missed long ago drops off instead of nagging forever.
    expect(banners).toHaveTextContent('2026-10-12');
    expect(banners).not.toHaveTextContent('2026-07-10');
    // Where the date comes from, and when that was read.
    expect(banners).toHaveTextContent('2026-10-10');

    await userEvent.click(screen.getByRole('button', { name: `Filed outside ${APP_NAME}` }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/tax/deadlines/filed-elsewhere', {
        kind: 'vat_return',
        periodEnd: '2026-09-30',
        filed: true,
      }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith(
        expect.stringContaining('periodStart=2026-07-01&periodEnd=2026-09-30'),
        expect.anything(),
      ),
    );
  });

  it('always carries the advice disclaimer', async () => {
    mockApi();
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/not a substitute for advice/)).toBeInTheDocument();
  });

  describe('export', () => {
    beforeEach(() => {
      // jsdom implements neither, and both are needed to hand a blob over.
      URL.createObjectURL = vi.fn(() => 'blob:fake');
      URL.revokeObjectURL = vi.fn();
    });

    it.each(['pdf', 'xlsx', 'csv'] as const)('downloads the return as %s', async format => {
      mockApi();
      get.mockImplementation(async (url: string) => {
        if (url.startsWith('/tax/returns/export')) return { data: new Blob(['x']) };
        if (url.startsWith('/tax/returns/period')) {
          return { data: returnRecord('draft') };
        }
        if (url.startsWith('/tax/returns/preview')) return { data: TOTALS };
        return { data: null };
      });
      renderWithQuery(<TaxReturnView />);

      await userEvent.click(await screen.findByRole('button', { name: format.toUpperCase() }));

      await waitFor(() =>
        expect(get).toHaveBeenCalledWith(
          expect.stringContaining(`format=${format}`),
          expect.objectContaining({ responseType: 'blob' }),
        ),
      );
    });

    it('reports a failed export instead of downloading nothing', async () => {
      mockApi();
      get.mockImplementation(async (url: string) => {
        if (url.startsWith('/tax/returns/export')) throw new Error('boom');
        if (url.startsWith('/tax/returns/period')) {
          return { data: returnRecord('draft') };
        }
        if (url.startsWith('/tax/returns/preview')) return { data: TOTALS };
        return { data: null };
      });
      renderWithQuery(<TaxReturnView />);

      await userEvent.click(await screen.findByRole('button', { name: 'PDF' }));

      expect(await screen.findByText(/Could not export the return as PDF/)).toBeInTheDocument();
    });

    it('releases the object URL so the blob is not held for the page lifetime', async () => {
      mockApi();
      get.mockImplementation(async (url: string) => {
        if (url.startsWith('/tax/returns/export')) return { data: new Blob(['x']) };
        if (url.startsWith('/tax/returns/period')) {
          return { data: returnRecord('draft') };
        }
        if (url.startsWith('/tax/returns/preview')) return { data: TOTALS };
        return { data: null };
      });
      renderWithQuery(<TaxReturnView />);

      await userEvent.click(await screen.findByRole('button', { name: 'XLSX' }));

      await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalled());
    });
  });

  it('prints dashes for the headline figures while a row has no rate, and names the currency', async () => {
    mockApi({
      totals: {
        ...TOTALS,
        outputTax: null,
        inputTax: null,
        netPayable: null,
        missingRates: [{ transactionId: 'c', date: '2026-02-12', currency: 'XTS', counterparty: 'ACME Store' }],
      },
    });
    renderWithQuery(<TaxReturnView />);

    expect(await screen.findByText(/XTS/)).toBeInTheDocument();
    for (const label of ['Output tax', 'Input tax', 'Payable']) {
      expect(screen.getByText(label).nextElementSibling).toHaveTextContent(/^—$/);
    }
  });
});
