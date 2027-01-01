// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetWorthData } from '@/app/(main)/net-worth/hooks/useNetWorth';
import type { NetWorthGroup } from '@/app/lib/contracts';
import { walletItem } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { BalancesCard } from './BalancesCard';
import { currentMonthKey } from './month-end';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({
  default: { get: apiGet },
  apiBaseUrl: 'http://api.test/api/v1',
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import('./__tests__/intlayer-mock');
  return {
    useIntlayer: () =>
      autoDictionary({
        notCountedRates: value('No exchange rate for {{currencies}}'),
        missingRatesAction: value('Set a rate'),
        setRateForDay: value('Set a rate for {{day}}'),
        title: value('Balances'),
        empty: value('Nothing here yet'),
        rangeAll: value('All time'),
        assets: value('Assets'),
        liabilities: value('Liabilities'),
        viewAll: value('View all'),
        netWorthPeriod: value('Period'),
        outsideAccounts: value('Outside accounts'),
      }),
    useLocale: () => ({ locale: 'en' }),
  };
});
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

/** The mocked dictionary answers a group's name with its own path. */
const nameOf = (group: NetWorthGroup) => `groups.${group.key}`;

const CASH: NetWorthGroup = {
  key: 'cash',
  side: 'asset',
  amount: 1200,
  changePercent: 20,
  series: [1000, 1200],
  lines: [{ id: 'cash', code: 'ASSET_CASH', name: 'Cash', amount: 1200 }],
};
const CRYPTO: NetWorthGroup = {
  key: 'crypto',
  side: 'asset',
  amount: 300,
  changePercent: -10,
  series: [330, 300],
  lines: [{ id: 'coins', code: 'ASSET_COINS', name: 'Coin Wallet', amount: 300 }],
};
const LOANS: NetWorthGroup = {
  key: 'loans',
  side: 'liability',
  amount: 400,
  changePercent: 5,
  series: [380, 400],
  lines: [{ id: 'car-loan', code: 'LIABILITY_CAR', name: 'Car Loan', amount: 400 }],
};
const CARDS: NetWorthGroup = {
  key: 'credit_cards',
  side: 'liability',
  amount: 250,
  changePercent: null,
  series: [0, 250],
  lines: [{ id: 'debts:cards', code: 'LIABILITY_ACCOUNT_DEBTS', name: 'Account debts', amount: 250 }],
};

const ACCOUNT = { id: 'acc-1', name: 'Everyday Account', currency: 'EUR', balance: 950 };
const CARD = { id: 'card-1', name: 'Travel Card', type: 'credit_card', currency: 'USD', balance: -250 } as const;
const LOAN = { id: 'loan-1', name: 'Car Loan Account', type: 'loan', currency: 'USD', balance: -900 } as const;

function netWorth(groups: NetWorthGroup[]): NetWorthData {
  return {
    range: '30d',
    from: '2026-09-05',
    to: '2026-10-05',
    currency: 'USD',
    current: 1100,
    previous: 950,
    change: 150,
    changePercent: 15.79,
    assetsTotal: 1500,
    liabilitiesTotal: 400,
    series: [],
    breakdown: [],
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
    attribution: { byAccount: [], byKind: [], missing: [] },
    savings: { income: 0, kept: 0, rate: null, missing: [] },
    allTimeHigh: null,
    byAssetClass: [],
    groups,
    properties: [],
  };
}

const HELD = { id: 'held-1', name: 'Held for a friend', currency: 'EUR', balance: 400, includeInNetWorth: false };

function answer(
  groups: NetWorthGroup[],
  { outside = 0, accounts = [] }: { outside?: number | null; accounts?: Parameters<typeof walletItem>[0][] } = {},
) {
  apiGet.mockImplementation(async (url: string) =>
    url === '/wallets/summary'
      ? { data: { currency: 'USD', assets: 0, debts: 0, outsideAccounts: outside, overpaidDebts: 0, unconverted: [] } }
      : url.startsWith('/wallets')
      ? { data: [walletItem(ACCOUNT), walletItem(CARD), walletItem(LOAN), walletItem(HELD), ...accounts.map(walletItem)] }
      : { data: netWorth(groups) },
  );
}

const THIS_MONTH = currentMonthKey();

describe('BalancesCard', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  it('lists what is owned, then what is owed, with each side totalled', async () => {
    answer([CASH, CRYPTO, LOANS]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    await waitFor(() => expect(screen.getByText('Assets')).toBeInTheDocument());
    const [assets, liabilities] = screen.getAllByRole('list').slice(0, 2);
    expect(within(assets).getByText(nameOf(CASH))).toBeInTheDocument();
    expect(within(assets).getByText(nameOf(CRYPTO))).toBeInTheDocument();
    expect(within(liabilities).getByText(nameOf(LOANS))).toBeInTheDocument();
    expect(screen.getByText('$1,500')).toBeInTheDocument();
  });

  it('names the currency behind a dash and links to the first day it is needed', async () => {
    apiGet.mockResolvedValue({
      data: {
        ...netWorth([CASH]),
        assetsTotal: null,
        missingRates: ['XTS'],
        missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
      },
    });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('XTS'));
    expect(screen.getByRole('link', { name: /Set a rate/ })).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04',
    );
  });

  it('prints a dash for the group a missing rate reaches, and keeps the others', async () => {
    const cash: NetWorthGroup = {
      ...CASH,
      amount: null,
      changePercent: null,
      series: [1000, null],
      lines: [{ ...CASH.lines[0], amount: null }],
    };
    apiGet.mockResolvedValue({
      data: {
        ...netWorth([cash, CRYPTO]),
        assetsTotal: null,
        liabilitiesTotal: null,
        missingRates: ['XTS'],
      },
    });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    await waitFor(() => expect(screen.getByText(nameOf(CASH))).toBeInTheDocument());
    // No percent at all for cash, signed or not; the crypto row keeps its signed one.
    expect(screen.queryByText(/20\.0%/)).not.toBeInTheDocument();
    expect(screen.getByText('−10.0%')).toBeInTheDocument();
    // The cash row and the assets total over it.
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.getByText('$300')).toBeInTheDocument();
  });

  it('colours a growing debt as bad news and a falling asset too', async () => {
    answer([CASH, CRYPTO, LOANS]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    await waitFor(() => expect(screen.getByText('+5.0%')).toBeInTheDocument());
    expect(screen.getByText('+20.0%').closest('[class*="trend--"]')?.className).toContain('--up');
    expect(screen.getByText('−10.0%').closest('[class*="trend--"]')?.className).toContain('--down');
    expect(screen.getByText('+5.0%').closest('[class*="trend--"]')?.className).toContain('--down');
  });

  it('signs the percent the way the amount beside it is signed, with no minus on a zero', async () => {
    // Crypto fell 10%; investments moved 0.04%, which rounds to nothing.
    const investments: NetWorthGroup = {
      key: 'investments',
      side: 'asset',
      amount: 2500,
      changePercent: -0.04,
      series: [2501, 2500],
      lines: [{ id: 'fund', code: 'ASSET_FUND', name: 'Index Fund', amount: 2500 }],
    };
    answer([CRYPTO, investments]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    // U+2212, as the "−$250" a group starting at zero shows.
    expect(await screen.findByText('−10.0%')).toBeInTheDocument();
    expect(screen.getByText('0.0%')).toBeInTheDocument();
    expect(screen.queryByText(/[-−+]0\.0%/)).not.toBeInTheDocument();
  });

  it('opens cash onto the accounts it is made of', async () => {
    answer([CASH]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    const toggle = await screen.findByRole('button', { expanded: false });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const link = await screen.findByRole('link', { name: new RegExp(ACCOUNT.name) });
    expect(link).toHaveAttribute('href', `/accounts/${ACCOUNT.id}`);
    expect(link).toHaveTextContent('€950');
  });

  it('keeps the minus of an overdrawn account', async () => {
    const overdrawn = { id: 'acc-2', name: 'Overdrawn Account', currency: 'EUR', balance: -500 };
    answer([CASH], { accounts: [overdrawn] });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    fireEvent.click(await screen.findByRole('button', { expanded: false }));

    expect(await screen.findByRole('link', { name: new RegExp(overdrawn.name) })).toHaveTextContent('-€500');
  });

  it('lists a card paid past zero under cash, which counts it, not under the cards it owes nothing on (#1984)', async () => {
    const overpaid = { id: 'card-2', name: 'Overpaid Card', type: 'credit_card', currency: 'USD', balance: 40 } as const;
    answer([CASH, CARDS], { accounts: [overpaid] });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    const [cash, cards] = await screen.findAllByRole('button', { expanded: false });
    fireEvent.click(cards);
    expect(await screen.findByRole('link', { name: new RegExp(CARD.name) })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: new RegExp(overpaid.name) })).not.toBeInTheDocument();

    fireEvent.click(cash);
    expect(await screen.findByRole('link', { name: new RegExp(overpaid.name) })).toHaveTextContent('$40');
    expect(screen.getByRole('link', { name: new RegExp(overpaid.name) })).not.toHaveTextContent('-');
  });

  it('lists a card with no balance under cash too, as "—", since cash waits for it (#1984)', async () => {
    const unknown = { id: 'card-3', name: 'Unrated Card', type: 'credit_card', currency: 'USD', balance: null } as const;
    answer([{ ...CASH, amount: null }, { ...CARDS, amount: null }], { accounts: [unknown] });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    const [cash, cards] = await screen.findAllByRole('button', { expanded: false });
    fireEvent.click(cash);
    expect(await screen.findByRole('link', { name: new RegExp(unknown.name) })).toHaveTextContent('—');
    fireEvent.click(cards);
    await waitFor(() => expect(screen.getAllByRole('link', { name: new RegExp(unknown.name) })).toHaveLength(2));
  });

  it('lists the money no account holds, which the cash total has', async () => {
    answer([CASH], { outside: -160 });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    fireEvent.click(await screen.findByRole('button', { expanded: false }));

    const link = await screen.findByRole('link', { name: /Outside accounts/ });
    expect(link).toHaveTextContent('-$160');
    expect(link).toHaveAttribute('href', '/accounts');
  });

  it('leaves today\'s money outside accounts out of a past month', async () => {
    answer([CASH], { outside: 160 });
    renderWithQuery(<BalancesCard month="2026-01" monthLabel="January" />);

    fireEvent.click(await screen.findByRole('button', { expanded: false }));

    await screen.findByRole('link', { name: new RegExp(ACCOUNT.name) });
    expect(apiGet).not.toHaveBeenCalledWith('/wallets/summary', expect.anything());
    expect(screen.queryByText('Outside accounts')).not.toBeInTheDocument();
  });

  it('shows a few cents of overdraft as zero, without a minus', async () => {
    const cents = { id: 'acc-3', name: 'Cents Account', currency: 'EUR', balance: -0.3 };
    answer([CASH], { accounts: [cents] });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    fireEvent.click(await screen.findByRole('button', { expanded: false }));

    expect(await screen.findByRole('link', { name: new RegExp(cents.name) })).toHaveTextContent(`${cents.name}€0`);
  });

  it('says nothing about money outside accounts when there is none, and a dash without a rate', async () => {
    answer([CASH]);
    const { unmount } = renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);
    fireEvent.click(await screen.findByRole('button', { expanded: false }));
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/wallets/summary', expect.anything()));
    await screen.findByRole('link', { name: new RegExp(ACCOUNT.name) });
    expect(screen.queryByText('Outside accounts')).not.toBeInTheDocument();
    unmount();

    answer([CASH], { outside: null });
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);
    fireEvent.click(await screen.findByRole('button', { expanded: false }));
    expect(await screen.findByRole('link', { name: /Outside accounts/ })).toHaveTextContent('—');
  });

  it('leaves an account set not to count out of cash, as the total does', async () => {
    answer([CASH]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    fireEvent.click(await screen.findByRole('button', { expanded: false }));

    expect(await screen.findByRole('link', { name: new RegExp(ACCOUNT.name) })).toBeInTheDocument();
    expect(screen.queryByText(HELD.name)).not.toBeInTheDocument();
  });

  it('opens any other group onto its sheet lines', async () => {
    answer([LOANS]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    fireEvent.click(await screen.findByRole('button', { expanded: false }));

    const line = LOANS.lines[0];
    expect(screen.getByRole('link', { name: new RegExp(line.name) })).toHaveAttribute(
      'href',
      '/net-worth',
    );
    expect(apiGet).not.toHaveBeenCalledWith('/wallets', expect.anything());
  });

  it('shows the amount that came when the window starts at zero', async () => {
    answer([CARDS]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    const trend = await screen.findByText(/^\+/);
    expect(trend).toHaveTextContent('+$250');
    // A new debt is bad news.
    expect(trend.className).toContain('--down');
  });

  it('opens credit cards onto the card accounts only', async () => {
    answer([CARDS]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    fireEvent.click(await screen.findByRole('button', { expanded: false }));

    const link = await screen.findByRole('link', { name: new RegExp(CARD.name) });
    expect(link).toHaveAttribute('href', `/accounts/${CARD.id}`);
    expect(link).toHaveTextContent(`${CARD.name}$250`);
    expect(screen.queryByText(LOAN.name)).not.toBeInTheDocument();
    expect(screen.queryByText(ACCOUNT.name)).not.toBeInTheDocument();
  });

  it('says how to fill it when nothing is on the sheet', async () => {
    answer([]);
    renderWithQuery(<BalancesCard month={THIS_MONTH} monthLabel="This month" />);

    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument();
  });
});
