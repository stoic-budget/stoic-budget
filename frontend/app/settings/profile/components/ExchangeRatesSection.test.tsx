import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enTx as tx } from '@/app/settings/profile/helpers/en-tx';
import { getQueryClient } from '@/app/lib/query-client';
import { ExchangeRatesSection } from './ExchangeRatesSection';

const getMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({ default: { get: getMock, post: postMock } }));
vi.mock('@/app/i18n', () => ({ useLocale: () => ({ locale: 'en' }) }));
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(search.current) }));
vi.mock('@/app/components/CustomDatePicker', () => ({
  default: ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
    <input aria-label={label} value={value} onChange={event => onChange(event.target.value)} />
  ),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

describe('ExchangeRatesSection', () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
    search.current = '';
    answer({});
  });

  const TODAY = '2026-10-02';
  const answer = (usd: Partial<{ rate: number | null; firstMissingDay: string | null }>) =>
    getMock.mockResolvedValue({
      data: {
        currency: 'EUR',
        today: TODAY,
        currencies: [
          {
            currency: 'USD',
            rate: 0.8824336319459329,
            rateDate: '2026-10-01',
            stale: false,
            rows: 2,
            firstMissingDay: null,
            ...usd,
          },
        ],
        missing: [],
      },
    });
  const dateField = () => screen.findByLabelText(tx(['exchangeRatesCard', 'colDate']));
  const typeRateAndSave = () => {
    fireEvent.change(
      screen.getByLabelText(tx(['exchangeRatesCard', 'colRate']).replace('{{currency}}', 'EUR')),
      { target: { value: '0,9' } },
    );
    fireEvent.click(screen.getByRole('button', { name: tx(['exchangeRatesCard', 'setRate']) }));
  };

  const typeRate = (value: string) =>
    fireEvent.change(
      screen.getByLabelText(tx(['exchangeRatesCard', 'colRate']).replace('{{currency}}', 'EUR')),
      { target: { value } },
    );

  it('refuses a rate that reads as thousands or as decimals, instead of sending it a thousand times off', async () => {
    answer({ rate: null, firstMissingDay: '2026-09-03' });
    postMock.mockResolvedValue({ data: {} });
    render(<ExchangeRatesSection tx={tx} />);
    await dateField();

    typeRate('1,380');
    const setRate = screen.getByRole('button', { name: tx(['exchangeRatesCard', 'setRate']) });
    fireEvent.click(setRate);

    expect(screen.getByText(tx(['exchangeRatesCard', 'rateUnreadable']))).toBeInTheDocument();
    expect(setRate).toBeDisabled();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('says so under the field when a rate cannot be read, instead of doing nothing', async () => {
    render(<ExchangeRatesSection tx={tx} />);
    await dateField();

    typeRate('12 650');

    expect(screen.getByText(tx(['exchangeRatesCard', 'rateUnreadable']))).toBeInTheDocument();
  });

  it('still reads a small rate typed with a decimal comma', async () => {
    postMock.mockResolvedValue({ data: {} });
    render(<ExchangeRatesSection tx={tx} />);
    await dateField();

    typeRate('0,0007');
    fireEvent.click(screen.getByRole('button', { name: tx(['exchangeRatesCard', 'setRate']) }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/exchange-rates/manual', expect.objectContaining({ rate: 0.0007 })),
    );
  });

  it('refuses a lone point before three digits too, and takes three decimals once a zero makes them plain', async () => {
    postMock.mockResolvedValue({ data: {} });
    render(<ExchangeRatesSection tx={tx} />);
    await dateField();

    typeRate('1.380');
    expect(screen.getByText(tx(['exchangeRatesCard', 'rateUnreadable']))).toBeInTheDocument();

    typeRate('3,6750');
    fireEvent.click(screen.getByRole('button', { name: tx(['exchangeRatesCard', 'setRate']) }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/exchange-rates/manual', expect.objectContaining({ rate: 3.675 })),
    );
  });

  it('saves for the day the link named', async () => {
    search.current = 'tab=data&section=exchange-rates&day=2026-09-09';
    answer({ firstMissingDay: '2026-09-09' });
    postMock.mockResolvedValue({ data: {} });
    render(<ExchangeRatesSection tx={tx} />);

    expect(await dateField()).toHaveValue('2026-09-09');
    typeRateAndSave();

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/exchange-rates/manual', {
        from: 'USD',
        to: 'EUR',
        rate: 0.9,
        date: '2026-09-09',
      }),
    );
  });

  it('marks every cached figure stale once a rate is saved, so the dash is not shown again', async () => {
    const invalidate = vi.spyOn(getQueryClient(), 'invalidateQueries');
    postMock.mockResolvedValue({ data: {} });
    render(<ExchangeRatesSection tx={tx} />);
    await dateField();
    typeRateAndSave();

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith());
    invalidate.mockRestore();
  });

  it('offers the earliest day without a rate rather than today when no day was named', async () => {
    answer({ firstMissingDay: '2026-09-03' });
    render(<ExchangeRatesSection tx={tx} />);

    expect(await dateField()).toHaveValue('2026-09-03');
  });

  it('keeps the earlier day when the link named a later one: a rate from there reaches both', async () => {
    search.current = 'tab=data&section=exchange-rates&day=2026-09-09';
    answer({ firstMissingDay: '2026-09-03' });
    render(<ExchangeRatesSection tx={tx} />);

    expect(await dateField()).toHaveValue('2026-09-03');
  });

  it('shows a readable rate and finds the field by its visible label', async () => {
    postMock.mockResolvedValue({ data: {} });
    render(<ExchangeRatesSection tx={tx} />);

    expect(await screen.findByText('1 USD = 0.882434 EUR')).toBeInTheDocument();
    expect(await dateField()).toHaveValue(TODAY);
    typeRateAndSave();

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/exchange-rates/manual', {
        from: 'USD',
        to: 'EUR',
        rate: 0.9,
        date: TODAY,
      }),
    );
  });

  it('offers the pair the link asked for when the list lacks it, and saves that pair', async () => {
    search.current = 'day=2026-09-09&need=CHF-EUR,NOK-ZAR';
    getMock.mockResolvedValue({
      data: { currency: 'CHF', today: TODAY, currencies: [], missing: [] },
    });
    postMock.mockResolvedValue({ data: {} });
    render(<ExchangeRatesSection tx={tx} />);
    const row = await screen.findByTestId('rate-row-NOK-ZAR');
    expect(row.textContent).toContain('NOK → ZAR');
    expect(screen.getByTestId('rate-row-CHF-EUR')).toBeTruthy();

    fireEvent.change(
      within(row).getByLabelText(tx(['exchangeRatesCard', 'colRate']).replace('{{currency}}', 'ZAR')),
      { target: { value: '1.7' } },
    );
    fireEvent.click(within(row).getByRole('button'));
    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/exchange-rates/manual', {
        from: 'NOK',
        to: 'ZAR',
        rate: 1.7,
        date: '2026-09-09',
      }),
    );
  });
});
