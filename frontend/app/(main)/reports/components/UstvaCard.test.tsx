// @vitest-environment jsdom
import { renderWithQuery } from '@/app/test/query-wrapper';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy(
      {},
      {
        get: (_target, key) => {
          const text = `${String(key)} {{year}}|{{line}}|{{count}}|{{payee}}|{{net}}|{{tax}}|{{currencies}}`;
          return { value: text, toString: () => text };
        },
      },
    ),
}));

import { elsterAmount, type UstvaResult, UstvaCard } from './UstvaCard';

const PERIOD = { periodStart: '2026-03-01', periodEnd: '2026-03-31' };

function result(overrides: Partial<UstvaResult> = {}): UstvaResult {
  return {
    unsupported: null,
    form: {
      form: 'USt 1 A',
      year: 2026,
      sourceUrl: 'https://example.test/form',
      checkedAt: '2026-10-11',
      fields: [
        { kz: '81', line: 13, label: 'Steuerpflichtige Umsätze 19 %', kind: 'base', amount: 1251, transactionIds: ['t-1'] },
        { kz: '66', line: 38, label: 'Vorsteuerbeträge', kind: 'tax', amount: 57.01, transactionIds: ['t-2'] },
      ],
      kz83: 180.68,
      open: [],
    },
    missingRates: [],
    sondervorauszahlungDue: false,
    ...overrides,
  };
}

describe('elsterAmount', () => {
  it('writes bases in whole euros and tax with a decimal comma', () => {
    expect(elsterAmount(1251.99, 'base')).toBe('1251');
    expect(elsterAmount(-10.7, 'base')).toBe('-10');
    expect(elsterAmount(57.01, 'tax')).toBe('57,01');
    expect(elsterAmount(-19, 'tax')).toBe('-19,00');
  });
});

describe('UstvaCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing outside Germany', async () => {
    api.get.mockResolvedValue({ data: result({ unsupported: 'not_germany', form: null }) });
    const { container } = renderWithQuery(<UstvaCard period={PERIOD} lines={[]} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('lists each Kennzahl with its line and the amount ELSTER takes, then Kz 83', async () => {
    api.get.mockResolvedValue({ data: result() });
    renderWithQuery(
      <UstvaCard
        period={PERIOD}
        lines={[
          {
            transactionId: 't-1',
            date: '2026-03-10',
            counterparty: 'Acme GmbH',
            direction: 'output',
            currency: 'EUR',
            taxAmount: 237.69,
            netAmount: 1251,
            exchangeRate: 1,
            taxAmountConverted: 237.69,
          },
        ]}
      />,
    );

    const kz81 = await screen.findByTestId('ustva-kz-81');
    expect(kz81).toHaveTextContent('Kz 81');
    expect(kz81).toHaveTextContent('1251 €');
    expect(screen.getByTestId('ustva-kz-66')).toHaveTextContent('57,01 €');
    expect(screen.getByTestId('ustva-kz-83')).toHaveTextContent('180,68 €');

    // The rows behind a line.
    fireEvent.click(within(kz81).getByRole('button', { name: /^transactionsCount/ }));
    const row = within(kz81).getByText(
      (_, element) =>
        element?.tagName === 'P' && element.textContent === '2026-03-10 · Acme GmbH · 237.69',
    );
    // The amount alone is hidden in privacy mode; the date and the payee stay readable.
    expect(row.querySelector('.seneca-private')).toHaveTextContent(/^237\.69$/);
  });

  it('marks a payee as supplying services from an open item', async () => {
    api.get.mockResolvedValue({
      data: result({
        form: {
          ...(result().form as NonNullable<UstvaResult['form']>),
          open: [
            {
              reason: 'supply_type_unknown',
              direction: 'expense',
              lines: [25, 26, 28, 30],
              net: 119,
              tax: 22.61,
              payeeId: 'p-1',
              payeeName: 'Google Ireland',
              transactionIds: ['t-3'],
            },
          ],
        },
      }),
    });
    api.patch.mockResolvedValue({ data: {} });
    renderWithQuery(<UstvaCard period={PERIOD} lines={[]} />);

    const open = await screen.findByTestId('ustva-open');
    expect(open).toHaveTextContent('Google Ireland|119,00|22,61');
    fireEvent.click(within(open).getByRole('button', { name: /^markServices/ }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/payees/p-1', { supplyType: 'services' }),
    );
  });

  it('shows under each Kennzahl the part of a row paying invoices at several rates', async () => {
    const part = (ratePercent: number, tax: number) => ({
      transactionId: 't-mixed',
      date: '2026-03-10',
      counterparty: 'ACME Store GmbH',
      direction: 'output' as const,
      currency: 'EUR',
      taxAmount: tax,
      netAmount: 100,
      ratePercent,
      exchangeRate: 1,
      taxAmountConverted: tax,
    });
    api.get.mockResolvedValue({
      data: result({
        form: {
          ...(result().form as NonNullable<UstvaResult['form']>),
          fields: [
            { kz: '81', line: 13, label: '19 %', kind: 'base', amount: 100, transactionIds: ['t-mixed'] },
            { kz: '86', line: 14, label: '7 %', kind: 'base', amount: 100, transactionIds: ['t-mixed'] },
          ],
        },
      }),
    });
    renderWithQuery(<UstvaCard period={PERIOD} lines={[part(19, 19), part(7, 7)]} />);

    const rowIn = async (kz: string) => {
      const field = await screen.findByTestId(`ustva-kz-${kz}`);
      fireEvent.click(within(field).getByRole('button', { name: /^transactionsCount/ }));
      return within(field).getByText(
        (_, element) => element?.tagName === 'P' && element.textContent?.startsWith('2026-03-10') === true,
      );
    };
    expect(await rowIn('81')).toHaveTextContent('19.00');
    expect(await rowIn('86')).toHaveTextContent('7.00');
  });

  it('asks to split by hand a row whose rates can no longer be told apart', async () => {
    api.get.mockResolvedValue({
      data: result({
        form: {
          ...(result().form as NonNullable<UstvaResult['form']>),
          open: [
            {
              reason: 'rate_unknown',
              direction: 'income',
              lines: [13, 14, 16],
              net: 200,
              tax: 26,
              payeeId: null,
              payeeName: null,
              transactionIds: ['t-mixed'],
            },
          ],
        },
      }),
    });
    renderWithQuery(<UstvaCard period={PERIOD} lines={[]} />);

    const open = await screen.findByTestId('ustva-open');
    expect(open).toHaveTextContent('openRateUnknown');
    expect(open).toHaveTextContent('200,00|26,00');
    expect(within(open).queryByRole('button', { name: /^markServices/ })).toBeNull();
  });

  it('says when the year form was not checked', async () => {
    api.get.mockResolvedValue({ data: result({ unsupported: 'form_year_unknown', form: null }) });
    renderWithQuery(<UstvaCard period={{ periodStart: '2025-12-01', periodEnd: '2025-12-31' }} lines={[]} />);
    expect(await screen.findByText(/^formUnknown 2025/)).toBeInTheDocument();
  });

  it('prints dashes with nothing to copy while a row has no exchange rate', async () => {
    const form = result().form as NonNullable<UstvaResult['form']>;
    api.get.mockResolvedValue({
      data: result({
        form: {
          ...form,
          fields: form.fields.map(field => ({ ...field, amount: null })),
          kz83: null,
          open: [
            {
              reason: 'zero_rated',
              direction: 'income',
              lines: [41],
              net: null,
              tax: null,
              payeeId: null,
              payeeName: null,
              transactionIds: ['t-3'],
            },
          ],
        },
        missingRates: [{ transactionId: 't-4', date: '2026-03-12', currency: 'XTS' }],
      }),
    });
    renderWithQuery(<UstvaCard period={PERIOD} lines={[]} />);

    const kz81 = await screen.findByTestId('ustva-kz-81');
    for (const id of ['ustva-kz-81', 'ustva-kz-66', 'ustva-kz-83']) {
      expect(screen.getByTestId(id)).toHaveTextContent('— €');
    }
    expect(screen.getByText(/missingRates .*XTS/)).toBeInTheDocument();
    expect(within(kz81).queryByRole('button', { name: /^copy/ })).toBeNull();
    expect(
      within(screen.getByTestId('ustva-kz-83')).queryByRole('button', { name: /^copy/ }),
    ).toBeNull();
    expect(screen.getByTestId('ustva-open')).toHaveTextContent('—|—');
  });
});
