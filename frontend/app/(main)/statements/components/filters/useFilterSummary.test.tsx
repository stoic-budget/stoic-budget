// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notifyUserFormatChanged } from '@/app/lib/user-format-store';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ between: { value: '{subject} between {from} and {to}' } }),
  useLocale: () => ({ locale: 'en' }),
}));

import { useFilterSummary } from './useFilterSummary';

const span = { kind: 'between', from: new Date(2026, 11, 1), to: new Date(2026, 11, 31) } as const;

function Title(): React.JSX.Element {
  const summarize = useFilterSummary();
  return <h2>{summarize('All transactions', span, [])}</h2>;
}

const storeDateFormat = (dateFormat: string) =>
  window.localStorage.setItem('user', JSON.stringify({ dateFormat }));

afterEach(() => window.localStorage.clear());

describe('useFilterSummary', () => {
  it('writes the period in the chosen date format', async () => {
    storeDateFormat('dmy');
    render(<Title />);

    expect(
      await screen.findByText('All transactions between 01.12.2026 and 31.12.2026'),
    ).toBeTruthy();
  });

  it('follows the date format the moment it is changed in settings', async () => {
    render(<Title />);
    expect(screen.getByText('All transactions between December 1, 2026 and December 31, 2026')).toBeTruthy();

    storeDateFormat('ymd');
    act(() => notifyUserFormatChanged());

    expect(
      await screen.findByText('All transactions between 2026-12-01 and 2026-12-31'),
    ).toBeTruthy();
  });

  it('hydrates the server-drawn heading without a mismatch, then shows the chosen format', async () => {
    // The server has no stored user: it draws the language's own format.
    const html = renderToString(<Title />);
    storeDateFormat('dmy');
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const onRecoverableError = vi.fn();

    await act(async () => {
      hydrateRoot(container, <Title />, { onRecoverableError });
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.textContent).toBe('All transactions between 01.12.2026 and 31.12.2026');
    container.remove();
  });
});
