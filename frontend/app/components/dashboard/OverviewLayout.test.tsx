// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import {
  DEFAULT_OVERVIEW_ROWS,
  OVERVIEW_SECTION_IDS,
  type OverviewSectionId,
} from './overview-layout';
import { OverviewLayout } from './OverviewLayout';
import { currentMonthKey } from './month-end';
import { OverviewMonthProvider } from './overview-month';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import('./__tests__/intlayer-mock');
  return {
    useIntlayer: () =>
      autoDictionary({
        layoutDragHandle: value('Drag to move'),
        layoutReset: value('Reset layout'),
        pickerButton: value('Widgets'),
      }),
  };
});

function sections(overrides: Partial<Record<OverviewSectionId, React.ReactNode>> = {}) {
  const all = Object.fromEntries(
    OVERVIEW_SECTION_IDS.map(id => [id, <div key={id}>{id} card</div>]),
  ) as Record<OverviewSectionId, React.ReactNode>;
  return { ...all, ...overrides };
}

function sectionOf(text: string): HTMLElement {
  const section = screen.getByText(text).closest<HTMLElement>('[data-overview-section]');
  if (!section) {
    throw new Error(`no section around ${text}`);
  }
  return section;
}

/** Columns of the twelve a section spans. */
function spanOf(text: string): string {
  return sectionOf(text).style.getPropertyValue('--overview-span');
}

function order(): string[] {
  return [...document.querySelectorAll('[data-overview-section]')].map(
    node => node.getAttribute('data-overview-section') ?? '',
  );
}

describe('OverviewLayout', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.put.mockReset().mockResolvedValue({ data: {} });
  });

  it('keeps a row of tiles one height and lets cards take their own', async () => {
    api.get.mockResolvedValue({
      data: {
        state: {
          overviewRows: [
            ['kpi-income', 'kpi-net'],
            ['goals', 'budgets'],
            // A tile beside a card takes its own height, like the card.
            ['safe-to-spend', 'recent-transactions'],
          ],
        },
      },
    });

    renderWithQuery(<OverviewLayout sections={sections()} />);

    const level = 'seneca-overview__section--level';
    await waitFor(() => expect(spanOf('goals card')).toBe('6'));
    expect(sectionOf('kpi-income card').classList).toContain(level);
    expect(sectionOf('kpi-net card').classList).toContain(level);
    expect(sectionOf('goals card').classList).not.toContain(level);
    expect(sectionOf('safe-to-spend card').classList).not.toContain(level);
  });

  it('lays the sections out as this person left them', async () => {
    api.get.mockResolvedValue({
      data: {
        state: {
          overviewRows: [
            ['getting-started'],
            ['net-worth', 'kpi-income', 'kpi-net'],
            ['goals'],
          ],
        },
      },
    });

    renderWithQuery(<OverviewLayout sections={sections()} />);

    await waitFor(() =>
      // The crypto card, on by itself now, takes a row under the full net worth row.
      expect(order().slice(0, 6)).toEqual([
        'getting-started',
        'net-worth',
        'kpi-income',
        'kpi-net',
        'crypto',
        'goals',
      ]),
    );
    expect(api.get).toHaveBeenCalledWith('/view-preferences/dashboard', expect.anything());
    expect(spanOf('net-worth card')).toBe('6');
    expect(spanOf('kpi-income card')).toBe('3');
    expect(spanOf('kpi-net card')).toBe('3');
    expect(spanOf('goals card')).toBe('12');
  });

  it('opens a layout saved before the tiles moved apart with the tiles in its place', async () => {
    api.get.mockResolvedValue({
      data: { state: { overviewRows: [['getting-started'], ['goals'], ['kpis']] } },
    });

    renderWithQuery(<OverviewLayout sections={sections()} />);

    await waitFor(() =>
      expect(order().slice(0, 5)).toEqual([
        'getting-started',
        'goals',
        'kpi-spent',
        'kpi-income',
        'kpi-net',
      ]),
    );
    expect(spanOf('kpi-spent card')).toBe('6');
    expect(spanOf('kpi-net card')).toBe('3');
  });

  it('lets a half take the whole row when its partner has nothing to show', async () => {
    api.get.mockResolvedValue({ data: { state: null } });

    renderWithQuery(<OverviewLayout sections={sections({ 'recent-transactions': null })} />);

    await waitFor(() => expect(spanOf('top-categories card')).toBe('12'));
    expect(spanOf('cash-runway card')).toBe('6');
  });

  it('hides an empty section by the same state its partner is sized by, and shows it once it draws', async () => {
    api.get.mockResolvedValue({ data: { state: null } });
    let load = () => {};
    function LateCard(): React.JSX.Element | null {
      const [loaded, setLoaded] = useState(false);
      load = () => setLoaded(true);
      return loaded ? <div>runway card</div> : null;
    }
    const isEmpty = (id: string) =>
      document
        .querySelector(`[data-overview-section="${id}"]`)
        ?.classList.contains('seneca-overview__section--empty');

    renderWithQuery(
      <OverviewLayout
        sections={sections({ 'recent-transactions': null, 'cash-runway': <LateCard /> })}
      />,
    );

    await waitFor(() => expect(isEmpty('cash-runway')).toBe(true));
    expect(isEmpty('recent-transactions')).toBe(true);
    expect(spanOf('top-categories card')).toBe('12');
    expect(spanOf('goals card')).toBe('12');

    act(() => load());
    await waitFor(() => expect(isEmpty('cash-runway')).toBe(false));
    expect(spanOf('runway card')).toBe('6');
    expect(spanOf('goals card')).toBe('6');
  });

  it('mutes the cards about today while another month is picked, and only them', async () => {
    api.get.mockResolvedValue({ data: { state: null } });

    const { unmount } = renderWithQuery(
      <OverviewMonthProvider value="2001-01">
        <OverviewLayout sections={sections()} />
      </OverviewMonthProvider>,
    );

    await waitFor(() =>
      expect(sectionOf('advice card')).toHaveClass('seneca-overview__section--muted'),
    );
    expect(sectionOf('safe-to-spend card')).toHaveClass('seneca-overview__section--muted');
    expect(sectionOf('cash-runway card')).not.toHaveClass('seneca-overview__section--muted');

    unmount();
    renderWithQuery(
      <OverviewMonthProvider value={currentMonthKey()}>
        <OverviewLayout sections={sections()} />
      </OverviewMonthProvider>,
    );

    await waitFor(() => expect(screen.getByText('advice card')).toBeInTheDocument());
    expect(sectionOf('advice card')).not.toHaveClass('seneca-overview__section--muted');
  });

  it('gives every section, each KPI tile included, a grip to drag it by', async () => {
    api.get.mockResolvedValue({ data: { state: null } });

    renderWithQuery(<OverviewLayout sections={sections()} />);

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Drag to move' })).toHaveLength(
        DEFAULT_OVERVIEW_ROWS.flat().length,
      ),
    );
  });

  it('offers a way back to the shipped layout only once it was changed', async () => {
    api.get.mockResolvedValue({ data: { state: { overviewRows: [['activity'], ['crypto']] } } });

    renderWithQuery(<OverviewLayout sections={sections()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reset layout' }));

    expect(api.put).toHaveBeenCalledWith('/view-preferences/dashboard', {
      state: { overviewRows: DEFAULT_OVERVIEW_ROWS, hiddenSections: [] },
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Reset layout' })).not.toBeInTheDocument(),
    );
    expect(order().slice(0, 3)).toEqual(['getting-started', 'kpi-income', 'kpi-spent']);
  });

  it('switches on a widget that is off by default from the picker', async () => {
    api.get.mockResolvedValue({ data: { state: null } });

    renderWithQuery(<OverviewLayout sections={sections()} />);

    expect(screen.queryByText('taxes card')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Widgets/ }));
    const taxes = screen.getByRole('menuitemcheckbox', { name: 'sections.taxes' });
    expect(taxes).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(taxes);

    expect(api.put).toHaveBeenCalledWith('/view-preferences/dashboard', {
      state: { overviewRows: [...DEFAULT_OVERVIEW_ROWS, ['taxes']], hiddenSections: [] },
    });
    expect(await screen.findByText('taxes card')).toBeInTheDocument();
  });

  it('hides a section from the picker and keeps it hidden', async () => {
    api.get.mockResolvedValue({ data: { state: null } });

    renderWithQuery(<OverviewLayout sections={sections()} />);

    fireEvent.click(await screen.findByRole('button', { name: /Widgets/ }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'sections.netWorth' }));

    await waitFor(() => expect(screen.queryByText('net-worth card')).toBeNull());
    const saved = api.put.mock.calls[0][1].state;
    expect(saved.hiddenSections).toEqual(['net-worth']);
    expect(saved.overviewRows.flat()).not.toContain('net-worth');
    expect(screen.getByRole('menuitemcheckbox', { name: 'sections.netWorth' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });
});
