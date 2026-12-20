// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { WhatChangedCard } from './WhatChangedCard';

const useWhatChanged = vi.hoisted(() => vi.fn());

vi.mock('./use-what-changed', () => ({ useWhatChanged }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: (key: string) =>
    new Proxy({}, { get: (_, name) => (key === 'overviewWidgets' && name === 'sections' ? new Proxy({}, { get: (_s, n) => String(n) }) : { value: `${key}.${String(name)} {{amount}}{{month}}{{range}}` }) }),
}));

const takeaways = { id: 'c1', name: 'Takeaways', amount: 90, usual: 35 };
const gym = { id: 'c2', name: 'Gym', amount: 20, usual: 50 };

describe('WhatChangedCard', () => {
  beforeEach(() => useWhatChanged.mockReset());

  it('draws nothing while the answer is not there', () => {
    useWhatChanged.mockReturnValue({ data: undefined });
    const { container } = renderWithQuery(<WhatChangedCard />);
    expect(container.textContent).toBe('');
  });

  it('draws nothing for a workspace without a spending category', () => {
    useWhatChanged.mockReturnValue({
      data: { currency: '', month: '', from: null, enough: false, up: [], down: [] },
    });
    const { container } = renderWithQuery(<WhatChangedCard />);
    expect(container.textContent).toBe('');
  });

  it('lists the categories above, then those below, each with its usual month', () => {
    useWhatChanged.mockReturnValue({
      data: { currency: 'EUR', month: '2026-11', from: '2026-08', enough: true, up: [takeaways], down: [gym] },
    });
    renderWithQuery(<WhatChangedCard />);
    const names = screen.getAllByRole('link').map(link => link.textContent ?? '');
    expect(names[0]).toContain('Takeaways');
    expect(names[1]).toContain('Gym');
    expect(screen.getByRole('link', { name: /Takeaways/ }).getAttribute('href')).toBe('/categories/c1');
    expect(screen.getByRole('link', { name: /Takeaways/ }).textContent).toContain('€90');
  });

  it('says there are too few months instead of an empty list', () => {
    useWhatChanged.mockReturnValue({
      data: { currency: 'EUR', month: '2026-11', from: null, enough: false, up: [], down: [] },
    });
    renderWithQuery(<WhatChangedCard />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText(/whatChangedCard\.empty/)).toBeTruthy();
  });
});
