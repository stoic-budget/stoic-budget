// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NetWorthData } from '../hooks/useNetWorth';
import { NetWorthBreakdown } from './NetWorthBreakdown';
import { NetWorthFigures } from './NetWorthFigures';
import { NetWorthRangeTabs } from './NetWorthRangeTabs';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useIntlayer: () =>
      autoDictionary({
        changeTitle: value('What changed it'),
        balanceSheet: value('Balance sheet'),
        assetClasses: value('By asset class'),
        riskTitle: value('Risk'),
        allocation: value('Asset allocation'),
        assets: value('Assets'),
        liabilities: value('Liabilities'),
        changeMoney: value('Money'),
        changeAdjustment: value('Balance adjustments'),
        changeRevaluation: value('Revaluation'),
        changeFx: value('Exchange rate'),
        savingsRate: value('{{rate}}% of {{income}} kept'),
        savingsUnknown: value('Share of income kept: —, no exchange rate for {{currencies}}'),
        changeSplitUnknown: value('What changed it: —, no exchange rate for {{currencies}}'),
      }),
    useLocale: () => ({ locale: 'en' }),
  };
});

const CASH = { id: 'line-cash', code: 'cash', name: 'Cash', amount: -300 };

function netWorth(overrides: Partial<NetWorthData> = {}): NetWorthData {
  return {
    range: '90d',
    from: '2026-08-29',
    to: '2026-11-27',
    currency: 'USD',
    current: 1000,
    previous: 1100,
    change: -100,
    changePercent: -9.09,
    assetsTotal: 1200,
    liabilitiesTotal: -200,
    series: [],
    breakdown: [{ code: 'cash', name: 'Cash', amount: 1200, percent: 100 }],
    byRisk: [],
    byRole: [],
    riskyPercent: 0,
    assetLines: [],
    missingRates: [],
    missing: [],
    allTimeHighMissing: [],
    firstQuoteCarried: [],
    excluded: [],
    accountsLeftOut: 0,
    attribution: {
      byAccount: [CASH],
      byKind: [
        { kind: 'money', amount: -300 },
        { kind: 'revaluation', amount: 200 },
        { kind: 'fx', amount: 0 },
      ],
      missing: [],
    },
    savings: { income: 2000, kept: 300, rate: 15, missing: [] },
    allTimeHigh: null,
    byAssetClass: [],
    groups: [],
    properties: [],
    ...overrides,
  };
}

describe('NetWorthBreakdown', () => {
  it('offers only the cuts that have something in them, and opens on what changed it', () => {
    render(<NetWorthBreakdown data={netWorth()} locale="en" classify={vi.fn()} focus={null} />);

    const tabs = screen.getAllByRole('tab').map(tab => tab.textContent);
    // No asset classes and no lines to rate: no empty tabs for them.
    expect(tabs).toEqual(['What changed it', 'Balance sheet']);
    expect(screen.getByRole('tab', { name: 'What changed it' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByText(CASH.name)).toBeInTheDocument();
  });

  it('switches to the balance sheet', () => {
    render(<NetWorthBreakdown data={netWorth()} locale="en" classify={vi.fn()} focus={null} />);

    fireEvent.click(screen.getByRole('tab', { name: 'Balance sheet' }));

    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.queryByText('−$300.00')).not.toBeInTheDocument();
  });

  it('turns to risk when the link arrives on the page already open', () => {
    const data = netWorth({ assetLines: [{ ...CASH, amount: 1200 } as never] });
    const view = render(
      <NetWorthBreakdown data={data} locale="en" classify={vi.fn()} focus={null} />,
    );

    view.rerender(
      <NetWorthBreakdown data={data} locale="en" classify={vi.fn()} focus="card:risk" />,
    );

    expect(screen.getByRole('tab', { name: 'Risk' }).getAttribute('aria-selected')).toBe('true');
  });

  it('opens on risk when a link asks for the risk card', () => {
    const line = {
      id: 'line-1',
      code: 'cash',
      name: 'Savings',
      amount: 1200,
      capitalRole: null,
      riskLevel: null,
    } as unknown as NetWorthData['assetLines'][number];

    const { container } = render(
      <NetWorthBreakdown
        data={netWorth({ assetLines: [line] })}
        locale="en"
        classify={vi.fn()}
        focus="card:risk"
      />,
    );

    expect(screen.getByRole('tab', { name: 'Risk' }).getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[data-attention="card:risk"]')).not.toBeNull();
  });
});

describe('NetWorthFigures', () => {
  it('shows both sides and what moved the total, coloured only where it moved', () => {
    render(<NetWorthFigures data={netWorth()} locale="en" />);

    expect(screen.getByText('Assets')).toBeInTheDocument();
    expect(screen.getByText('Liabilities')).toBeInTheDocument();
    expect(screen.getByText('−$300')).toBeInTheDocument();
    expect(screen.getByText('+$200')).toBeInTheDocument();
    // A zero has no sign.
    expect(screen.getByText('$0')).toBeInTheDocument();
    // The savings rate sits under the money the user moved.
    expect(screen.getByText(/15% of/)).toBeInTheDocument();
  });

  it('prints no signed zero for a move below half a unit', () => {
    const data = netWorth({
      attribution: { byAccount: [CASH], byKind: [{ kind: 'fx', amount: -0.2 }], missing: [] },
    });

    const { container } = render(<NetWorthFigures data={data} locale="en" />);

    expect(container.textContent).not.toContain('−$0');
    expect(screen.getByText('$0')).toBeInTheDocument();
  });

  it('says beside the figures which side figure a missing rate left unknown (#1790)', () => {
    const data = netWorth({
      attribution: {
        byAccount: [CASH],
        byKind: [
          { kind: 'money', amount: null },
          { kind: 'revaluation', amount: null },
          { kind: 'fx', amount: null },
        ],
        missing: [{ currency: 'XTS', firstDay: '2026-08-29' }],
      },
      savings: {
        income: null,
        kept: 300,
        rate: null,
        missing: [{ currency: 'XBT', firstDay: '2026-10-02' }],
      },
    });

    render(<NetWorthFigures data={data} locale="en" />);

    expect(
      screen.getByText(/Share of income kept: —, no exchange rate for XBT/),
    ).toBeInTheDocument();
    expect(screen.getByText(/What changed it: —, no exchange rate for XTS/)).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('says nothing about rates when every side figure is known', () => {
    render(<NetWorthFigures data={netWorth()} locale="en" />);

    expect(screen.queryByText(/no exchange rate/)).not.toBeInTheDocument();
  });
});

describe('Balance adjustments in the change', () => {
  const adjusted = (): NetWorthData =>
    netWorth({
      change: -315,
      attribution: {
        byAccount: [{ ...CASH, amount: -315 }],
        byKind: [
          { kind: 'money', amount: -15 },
          { kind: 'adjustment', amount: -300 },
        ],
        missing: [],
      },
      savings: { income: 0, kept: -15, rate: null, missing: [] },
    });

  it('names them apart from money on the figures', () => {
    render(<NetWorthFigures data={adjusted()} locale="en" />);

    expect(screen.getByText('Money')).toBeInTheDocument();
    expect(screen.getByText('−$15')).toBeInTheDocument();
    expect(screen.getByText('Balance adjustments')).toBeInTheDocument();
    expect(screen.getByText('−$300')).toBeInTheDocument();
  });
});

describe('NetWorthRangeTabs', () => {
  it('offers six windows, and names a seventh that a link opened', () => {
    const view = render(<NetWorthRangeTabs range="90d" isCustom={false} onChange={vi.fn()} />);
    expect(screen.getAllByRole('tab')).toHaveLength(6);

    view.rerender(<NetWorthRangeTabs range="3y" isCustom={false} onChange={vi.fn()} />);
    expect(screen.getByRole('tab', { name: '3Y' }).getAttribute('aria-selected')).toBe('true');
  });
});
