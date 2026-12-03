import { createTestQueryClient, renderWithQuery } from '@/app/test/query-wrapper';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { todayKey, useDailyQuote } from '@/app/hooks/useDailyQuote';
import { AdviceQuote } from './AdviceQuote';

const apiMocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: apiMocks }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'de' }),
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: key, toString: () => key }) }),
}));

const quote = {
  date: todayKey(),
  quote: {
    id: 'seneca-letter-2',
    text: 'It is not the man who has too little, but the man who craves more, that is poor.',
    author: 'Seneca',
    source: 'Moral Letters to Lucilius, Letter 2',
    sourceUrl: 'https://example.org/letter-2',
  },
  theme: 'temperance',
  reason: { insightId: 'i1', type: 'stoic.intent_gap', title: 'Leisure takes more than you planned' },
  vote: null,
};

/** The page's wiring: the quote from the cache, so a thumb shows pressed at once. */
function Harness({ enabled = true }: { enabled?: boolean }): React.JSX.Element | null {
  const { quote: today } = useDailyQuote({ enabled });
  return today ? <AdviceQuote quote={today} /> : null;
}

describe('AdviceQuote', () => {
  beforeEach(() => {
    apiMocks.get.mockReset().mockResolvedValue({ data: quote });
  });

  it('shows the quote with its source, asked for the reader day and language', async () => {
    renderWithQuery(<Harness />);

    expect(await screen.findByText(quote.quote.text)).toBeTruthy();
    expect(apiMocks.get).toHaveBeenCalledWith(
      '/insights/daily-quote',
      expect.objectContaining({ params: { date: quote.date, locale: 'de' } }),
    );
    expect(screen.getByRole('link', { name: quote.quote.source }).getAttribute('href')).toBe(
      quote.quote.sourceUrl,
    );
  });

  it('presses a thumb, sends it for the reader day, and takes it back on a second press', async () => {
    apiMocks.put
      .mockReset()
      .mockImplementation((_url: string, body: { vote: number }) =>
        Promise.resolve({ data: { vote: body.vote === 0 ? null : body.vote } }),
      );
    renderWithQuery(<Harness />);
    const more = await screen.findByRole('button', { name: 'quoteMore' });
    const url = `/insights/daily-quote/${quote.quote.id}/vote`;

    fireEvent.click(more);
    await waitFor(() => expect(more.getAttribute('aria-pressed')).toBe('true'));
    expect(apiMocks.put).toHaveBeenLastCalledWith(url, { vote: 1, date: quote.date });

    fireEvent.click(screen.getByRole('button', { name: 'quoteLess' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'quoteLess' }).getAttribute('aria-pressed')).toBe(
        'true',
      ),
    );
    expect(more.getAttribute('aria-pressed')).toBe('false');
    expect(apiMocks.put).toHaveBeenLastCalledWith(url, { vote: -1, date: quote.date });

    fireEvent.click(screen.getByRole('button', { name: 'quoteLess' }));
    expect(apiMocks.put).toHaveBeenLastCalledWith(url, { vote: 0, date: quote.date });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'quoteLess' }).getAttribute('aria-pressed')).toBe(
        'false',
      ),
    );
    // The quote stays on screen: a thumb is not a close.
    expect(screen.getByText(quote.quote.text)).toBeTruthy();
  });

  it('puts the previous thumb back when the vote fails', async () => {
    let fail: (error: Error) => void = () => undefined;
    apiMocks.put.mockReset().mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    renderWithQuery(<Harness />);
    const more = await screen.findByRole('button', { name: 'quoteMore' });

    fireEvent.click(more);
    await waitFor(() => expect(more.getAttribute('aria-pressed')).toBe('true'));
    fail(new Error('offline'));
    await waitFor(() => expect(more.getAttribute('aria-pressed')).toBe('false'));
    expect(apiMocks.put).toHaveBeenCalledTimes(1);
  });

  it('shows nothing once turned off, even the quote it already fetched', async () => {
    const client = createTestQueryClient();
    const view = (enabled: boolean): React.JSX.Element => (
      <QueryClientProvider client={client}>
        <Harness enabled={enabled} />
      </QueryClientProvider>
    );
    const { rerender } = render(view(true));
    expect(await screen.findByText(quote.quote.text)).toBeTruthy();

    rerender(view(false));
    expect(screen.queryByText(quote.quote.text)).toBeNull();
  });
});
