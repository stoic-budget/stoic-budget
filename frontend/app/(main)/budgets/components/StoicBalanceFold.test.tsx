// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StoicBalanceFold, stoicSummary } from './StoicBalanceFold';

const state = vi.hoisted(() => ({ params: new URLSearchParams() }));
const names = vi.hoisted(() => ({
  necessity: 'Necessity',
  work: 'Work',
  virtue: 'Virtue',
  leisure: 'Leisure',
  unclassified: 'Unclassified',
}));

vi.mock('next/navigation', () => ({ useSearchParams: () => state.params }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () =>
    new Proxy({}, { get: (_, key: string) => ({ value: key, toString: () => key }) }),
}));
vi.mock('../hooks/useStoicClassText', () => ({
  useClassText: () => ({
    names,
    t: new Proxy({}, { get: (_, key: string) => ({ value: key }) }),
  }),
}));
vi.mock('./StoicBalance', () => ({ StoicBalance: () => <p>the balance</p> }));
vi.mock('../hooks/useStoicBalance', async importOriginal => ({
  ...(await importOriginal<typeof import('../hooks/useStoicBalance')>()),
  useStoicBalance: () => ({
    balance: {
      missing: [],
      categories: [{ id: 'rent' }],
      months: [
        { actual: { necessity: 540, work: 0, virtue: 50, leisure: 210, unclassified: 200 } },
      ],
    },
  }),
}));

describe('stoicSummary', () => {
  it('names the two biggest classes of what was spent, never the unclassified', () => {
    expect(
      stoicSummary({ necessity: 540, work: 0, virtue: 50, leisure: 210, unclassified: 200 }, names),
    ).toBe('Necessity 54 % · Leisure 21 %');
  });

  it('is empty when nothing was spent', () => {
    expect(
      stoicSummary({ necessity: 0, work: 0, virtue: 0, leisure: 0, unclassified: 0 }, names),
    ).toBe('');
  });
});

describe('StoicBalanceFold', () => {
  beforeEach(() => {
    window.localStorage.clear();
    state.params = new URLSearchParams();
  });

  it('is folded to one line with the split, and opens on tap', () => {
    render(<StoicBalanceFold />);
    const toggle = screen.getByRole('button', { name: /stoicTitle/ });
    expect(toggle.textContent).toContain('Necessity 54 % · Leisure 21 %');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('the balance')).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByText('the balance')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'hide' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('remembers that it was opened', () => {
    const { unmount } = render(<StoicBalanceFold />);
    fireEvent.click(screen.getByRole('button', { name: /stoicTitle/ }));
    unmount();

    render(<StoicBalanceFold />);
    expect(screen.getByText('the balance')).toBeTruthy();
  });

  it('stays folded for a month link that only wants the list', () => {
    state.params = new URLSearchParams('month=2026-08&focus=budget:cat-1');
    render(<StoicBalanceFold />);
    expect(screen.queryByText('the balance')).toBeNull();
  });

  it('opens by itself when the advice links into it', () => {
    state.params = new URLSearchParams('focus=stoic:leisure');
    render(<StoicBalanceFold />);
    expect(screen.getByText('the balance')).toBeTruthy();
  });
});
