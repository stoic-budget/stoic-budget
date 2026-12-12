import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { LotDetailsInput, Metal, MetalsSummary, SellLotInput } from '../hooks/useMetals';
import { MetalsCard } from './MetalsCard';

const hookMock = vi.hoisted(() => ({
  summary: null as MetalsSummary | null,
  addLot: vi.fn(async () => undefined),
  deleteLot: vi.fn(async () => undefined),
  sellLot: vi.fn(async (_id: string, _input: SellLotInput) => undefined),
  updateLot: vi.fn(async (_id: string, _input: LotDetailsInput) => undefined),
  uploadPhoto: vi.fn(async (_id: string, _file: File) => undefined),
  removePhoto: vi.fn(async (_id: string) => undefined),
  setDealerDiscount: vi.fn(async (_metal: Metal, _percent: number) => undefined),
  refreshPrices: vi.fn(async () => undefined),
}));

vi.mock('@/app/hooks/useWorkspaceId', () => ({
  useWorkspaceId: () => 'workspace-1',
}));

vi.mock('../hooks/useMetals', async importOriginal => ({
  ...(await importOriginal<typeof import('../hooks/useMetals')>()),
  useMetals: () => ({
    summary: hookMock.summary,
    isPending: false,
    saving: false,
    addLot: hookMock.addLot,
    deleteLot: hookMock.deleteLot,
    sellLot: hookMock.sellLot,
    updateLot: hookMock.updateLot,
    uploadPhoto: hookMock.uploadPhoto,
    removePhoto: hookMock.removePhoto,
    setDealerDiscount: hookMock.setDealerDiscount,
    refreshPrices: hookMock.refreshPrices,
  }),
}));

const summary: MetalsSummary = {
  currency: 'EUR',
  value: 33745.1,
  cost: 30000,
  gain: 3745.1,
  unpricedLots: 0,
  dealerValue: 32057.85,
  realized: 0,
  sales: [],
  missing: [],
  dealerDiscount: { XAU: 5, XAG: 0, XPT: 0, XPD: 0 },
  insured: 0,
  accountId: 'acc-1',
  jurisdiction: null,
  byMetal: [
    {
      metal: 'XAU',
      fineOunces: 9.167,
      price: 3681.15,
      pricedAt: '2026-10-04T00:00:00.000Z',
      value: 33745.1,
      cost: 30000,
      gain: 3745.1,
      costPerOunce: 3272.72,
      unpricedLots: 0,
      dealerValue: 32057.85,
      dealerDiscount: 5,
      realized: 0,
    },
  ],
  lots: [
    {
      id: 'lot-1',
      metal: 'XAU',
      name: 'Krugerrand',
      quantity: 10,
      unitWeight: 1,
      weightUnit: 'ozt',
      purity: 0.9167,
      fineOunces: 9.167,
      price: 3681.15,
      priceCurrency: 'EUR',
      priceSource: 'auto',
      pricedAt: '2026-10-04T00:00:00.000Z',
      value: 33745.1,
      acquiredOn: '2026-03-14',
      counterparty: 'Degussa',
      costTotal: 30000,
      costCurrency: 'EUR',
      cost: 30000,
      gain: 3745.1,
      costPerOunce: 3272.72,
      premium: 2499,
      premiumPercent: 9.09,
      dealerValue: 32057.85,
      roi: 6.86,
      taxFreeFrom: '2027-03-14',
      photoUrl: null,
      storageLocation: null,
      insuredValue: null,
      insuredCurrency: null,
      insured: null,
      receipt: null,
      ownerUserId: null,
    },
  ],
};

describe('MetalsCard', () => {
  beforeEach(() => {
    hookMock.summary = null;
    hookMock.addLot.mockClear();
    hookMock.refreshPrices.mockClear();
    hookMock.sellLot.mockClear();
    hookMock.setDealerDiscount.mockClear();
    hookMock.updateLot.mockClear();
    hookMock.uploadPhoto.mockClear();
  });

  it('names the currency behind a cost with no rate, with the way to set one', () => {
    hookMock.summary = {
      ...summary,
      cost: null,
      gain: null,
      missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
    };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    expect(screen.getByRole('status')).toHaveTextContent('XTS');
    expect(screen.getByRole('link', { name: /Set a rate/ })).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('says there is no metal and hides the price refresh until there is', () => {
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    expect(screen.getByText('No metals yet')).toBeInTheDocument();
    // No form on the page: adding happens in a dialog.
    expect(screen.queryByLabelText('Purity')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add metal' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh prices' })).not.toBeInTheDocument();
  });

  it('shows the fine weight, not the gross weight, and the date the price is from', () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    // Ten one-ounce coins of 22 carat gold hold 9.167 ounces of gold.
    expect(screen.getAllByText('9.167 ozt').length).toBeGreaterThan(0);
    expect(screen.getByText('price from 2026-10-04')).toBeInTheDocument();
    expect(screen.getByText('Krugerrand')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh prices' }));
    expect(hookMock.refreshPrices).toHaveBeenCalledTimes(1);
  });

  describe('price age', () => {
    const lot = summary.lots[0];
    const withLot = (patch: Partial<typeof lot>) => {
      hookMock.summary = { ...summary, lots: [{ ...lot, ...patch }] };
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-10T12:00:00.000Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('warns once, with the oldest date, when an automatic quote is more than 3 days old', () => {
      hookMock.summary = {
        ...summary,
        lots: [lot, { ...lot, id: 'lot-2', pricedAt: '2026-10-02T00:00:00.000Z' }],
      };
      renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

      const warning = screen.getAllByTestId('metal-price-stale');
      expect(warning).toHaveLength(1);
      expect(warning[0]).toHaveTextContent('price from 2026-10-02 · outdated');
    });

    it('does not warn for a fresh automatic quote', () => {
      withLot({ pricedAt: '2026-10-09T00:00:00.000Z' });
      renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

      expect(screen.queryByTestId('metal-price-stale')).toBeNull();
    });

    it('does not warn for a price typed in by hand, however old', () => {
      withLot({ priceSource: 'manual', pricedAt: '2026-09-01T00:00:00.000Z' });
      renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

      expect(screen.queryByTestId('metal-price-stale')).toBeNull();
    });
  });

  it('adds a lot as pieces, weight and fineness, with the price under More details', async () => {
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add metal' }));
    const dialog = within(screen.getByRole('dialog'));

    fireEvent.change(dialog.getByLabelText('Quantity'), { target: { value: '10' } });
    fireEvent.change(dialog.getByLabelText('Weight of one'), { target: { value: '1' } });
    fireEvent.change(dialog.getByLabelText('Purity'), { target: { value: '0.9167' } });
    expect(dialog.queryByLabelText('Paid (EUR)')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'More details' }));
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Krugerrand' } });
    fireEvent.change(dialog.getByLabelText('Paid (EUR)'), { target: { value: '30000' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add lot' }));
    await waitFor(() => expect(hookMock.addLot).toHaveBeenCalled());

    expect(hookMock.addLot).toHaveBeenCalledWith({
      metal: 'XAU',
      name: 'Krugerrand',
      quantity: 10,
      unitWeight: 1,
      weightUnit: 'ozt',
      purity: 0.9167,
      costTotal: 30000,
      costCurrency: 'EUR',
      acquiredOn: undefined,
      counterparty: undefined,
    });
  });

  it('shows what a dealer would pay and the ROI measured against it', () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    // Melt is €33,745.10; a 5% dealer discount leaves €32,057.85.
    expect(screen.getAllByText('€32,057.85').length).toBeGreaterThan(0);
    expect(screen.getByText('+6.86%')).toBeInTheDocument();
    // The amount is an element of its own (privacy mode); the percent is beside it.
    expect(screen.getByText(/\(9\.09%\)/).textContent).toMatch(/\+€2,499\.00 \(9\.09%\)/);
  });

  it('says how many lots without a purchase price are left out of the gain (#655)', async () => {
    hookMock.summary = {
      ...summary,
      byMetal: summary.byMetal.map(totals => ({ ...totals, unpricedLots: 2 })),
    };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    expect(await screen.findByText(/: 2$/)).toBeInTheDocument();
  });

  it('shows a dash, not a zero gain, when no lot of the metal has a price', async () => {
    hookMock.summary = {
      ...summary,
      byMetal: summary.byMetal.map(totals => ({
        ...totals,
        gain: 0,
        cost: 0,
        costPerOunce: null,
        unpricedLots: 1,
      })),
    };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    await screen.findByText(/: 1$/);
    expect(screen.queryByText('+€0')).toBeNull();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('states the German holding period only for a workspace that files there', () => {
    hookMock.summary = { ...summary, jurisdiction: 'DE' };
    const { unmount } = renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    expect(screen.getByText('tax-free from 2027-03-14')).toBeInTheDocument();
    unmount();

    hookMock.summary = { ...summary, jurisdiction: 'ES' };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    expect(screen.queryByText('tax-free from 2027-03-14')).not.toBeInTheDocument();
  });

  it('sells pieces out of a lot, starting from what the dealer pays', async () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    fireEvent.click(screen.getByRole('button', { name: 'Sell' }));
    // The add-lot form has its own Quantity: ask the dialog, not the page.
    const dialog = within(await screen.findByRole('dialog'));
    const proceeds = dialog.getByLabelText('Proceeds (EUR)') as HTMLInputElement;
    expect(proceeds.value).toBe('32057.85');

    fireEvent.change(dialog.getByLabelText('Quantity'), { target: { value: '4' } });
    fireEvent.change(proceeds, { target: { value: '15000' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Sell' }));

    await waitFor(() => expect(hookMock.sellLot).toHaveBeenCalled());
    expect(hookMock.sellLot.mock.calls[0]?.[0]).toBe('lot-1');
    expect(hookMock.sellLot.mock.calls[0]?.[1]).toMatchObject({ quantity: 4, proceeds: 15000 });
  });

  it.each(['1,500', '1.500', 'about 10'])('does not sell for proceeds typed "%s"', typed => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sell' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Proceeds (EUR)'), { target: { value: typed } });

    expect(dialog.getByRole('button', { name: 'Sell' })).toBeDisabled();
  });

  it('shows no weight or result for a count the lot cannot cover', async () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    fireEvent.click(screen.getByRole('button', { name: 'Sell' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Quantity'), { target: { value: '40' } });

    // Ten coins cannot yield forty: the dialog says the range instead of a lie.
    expect(dialog.getByText('Quantity: 1…10')).toBeInTheDocument();
    expect(dialog.queryByText(/Realized/)).not.toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Sell' })).toBeDisabled();
  });

  it('saves a dealer discount when the field loses focus', () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    const field = screen.getByLabelText('Dealer discount, %');
    fireEvent.change(field, { target: { value: '7' } });
    fireEvent.blur(field);
    expect(hookMock.setDealerDiscount).toHaveBeenCalledWith('XAU', 7);
  });

  const typePaid = (paid: string) => {
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add metal' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Weight of one'), { target: { value: '1' } });
    fireEvent.click(dialog.getByRole('button', { name: 'More details' }));
    fireEvent.change(dialog.getByLabelText('Paid (EUR)'), { target: { value: paid } });
    return dialog.getByRole('button', { name: 'Add lot' });
  };

  it.each([
    ['1850,50', 1850.5, 'EUR'],
    ['1850.5', 1850.5, 'EUR'],
    // Spaces group digits, as in every money field.
    ['1 850', 1850, 'EUR'],
    ['', undefined, undefined],
  ])('saves a lot paid "%s" as %s', async (typed, costTotal, costCurrency) => {
    fireEvent.click(typePaid(typed));

    await waitFor(() => expect(hookMock.addLot).toHaveBeenCalled());
    expect(hookMock.addLot).toHaveBeenCalledWith(
      expect.objectContaining({ costTotal, costCurrency }),
    );
  });

  it('saves a lot whose weight is typed with a decimal comma', async () => {
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add metal' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Weight of one'), { target: { value: '31,1' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add lot' }));

    await waitFor(() => expect(hookMock.addLot).toHaveBeenCalled());
    expect(hookMock.addLot).toHaveBeenCalledWith(expect.objectContaining({ unitWeight: 31.1 }));
  });

  it.each(['1,850', '1.850', 'about 10'])('does not save a lot paid "%s"', typed => {
    expect(typePaid(typed)).toBeDisabled();
  });

  it('reads a dealer discount typed with a decimal comma', () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    const field = screen.getByLabelText('Dealer discount, %');
    fireEvent.change(field, { target: { value: '2,5' } });
    fireEvent.blur(field);
    expect(hookMock.setDealerDiscount).toHaveBeenCalledWith('XAU', 2.5);
  });

  const openLot = async () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Krugerrand' }));
    return within(await screen.findByRole('dialog'));
  };

  it.each([
    ['2500,50', 2500.5],
    ['2500.5', 2500.5],
    ['2 500', 2500],
    ['', undefined],
  ])('saves an insured value typed "%s" as %s', async (typed, insuredValue) => {
    const dialog = await openLot();
    fireEvent.change(dialog.getByLabelText('Insured for (EUR)'), { target: { value: typed } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(hookMock.updateLot).toHaveBeenCalled());
    expect(hookMock.updateLot.mock.calls[0]?.[1]?.insuredValue).toBe(insuredValue);
  });

  it.each(['2.500', '1,500', 'about 10'])('saves nothing over an insured value typed "%s"', async typed => {
    const dialog = await openLot();
    fireEvent.change(dialog.getByLabelText('Insured for (EUR)'), { target: { value: typed } });

    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('opens the lot details from its name and saves where it is kept', async () => {
    hookMock.summary = summary;
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    fireEvent.click(screen.getByRole('button', { name: 'Krugerrand' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Where it is kept'), {
      target: { value: 'Bank vault 12' },
    });
    fireEvent.change(dialog.getByLabelText('Insured for (EUR)'), { target: { value: '45000' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(hookMock.updateLot).toHaveBeenCalled());
    expect(hookMock.updateLot.mock.calls[0]?.[1]).toMatchObject({
      storageLocation: 'Bank vault 12',
      insuredValue: 45000,
      receiptId: null,
    });
  });

  it('shows the photo of a lot that has one', async () => {
    hookMock.summary = {
      ...summary,
      lots: [{ ...summary.lots[0], photoUrl: '/uploads/metal-photos/abc.jpg' }],
    };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    fireEvent.click(screen.getByRole('button', { name: 'Krugerrand' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByAltText('Photo: Krugerrand')).toHaveAttribute(
      'src',
      '/uploads/metal-photos/abc.jpg',
    );
  });

  it('lists the sales with what they realized', () => {
    hookMock.summary = {
      ...summary,
      realized: 3000,
      sales: [
        {
          id: 'sale-1',
          metal: 'XAU',
          lotName: 'Krugerrand',
          quantity: 4,
          fineOunces: 3.6668,
          proceeds: 15000,
          proceedsCurrency: 'EUR',
          costBasis: 12000,
          realized: 3000,
          soldOn: '2026-10-01',
          acquiredOn: '2026-03-14',
          counterparty: 'Degussa',
          ownerUserId: null,
        },
      ],
    };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    expect(screen.getByTestId('metal-sales')).toBeInTheDocument();
    expect(screen.getByText('2026-10-01')).toBeInTheDocument();
    expect(screen.getAllByText('+€3,000.00').length).toBeGreaterThan(0);
  });

  it('shows a dash, not a result, for a sale in a currency with no rate', () => {
    hookMock.summary = {
      ...summary,
      realized: null,
      byMetal: summary.byMetal.map(totals => ({ ...totals, realized: null })),
      sales: [
        {
          id: 'sale-2',
          metal: 'XAU',
          lotName: 'Krugerrand',
          quantity: 1,
          fineOunces: 1,
          proceeds: null,
          proceedsCurrency: 'XTS',
          costBasis: 12000,
          realized: null,
          soldOn: '2026-10-01',
          acquiredOn: '2026-03-14',
          counterparty: null,
          ownerUserId: null,
        },
      ],
    };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    const sales = within(screen.getByTestId('metal-sales'));
    expect(screen.getByTestId('metal-realized-total')).toHaveTextContent('Realized: —');
    // The metal's own line is a dash too, not a result left over from the sales that did have a rate.
    expect(screen.getByTestId('metal-realized-XAU')).toHaveTextContent('Realized: —');
    const cells = within(sales.getByText('Krugerrand').closest('tr') as HTMLElement).getAllByRole('cell');
    expect(cells.map(cell => cell.textContent)).toContain('—');
    expect(sales.queryByText(/NaN|null|€0\.00/)).toBeNull();
  });

  it('refuses a fineness entered as 999 instead of 0.999', () => {
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add metal' }));
    const dialog = within(screen.getByRole('dialog'));

    fireEvent.change(dialog.getByLabelText('Quantity'), { target: { value: '1' } });
    fireEvent.change(dialog.getByLabelText('Weight of one'), { target: { value: '1' } });
    fireEvent.change(dialog.getByLabelText('Purity'), { target: { value: '999' } });

    expect(dialog.getByRole('button', { name: 'Add lot' })).toBeDisabled();
  });

  it('prints a dash for a metal whose value and gain have no exchange rate, never zero', () => {
    hookMock.summary = {
      ...summary,
      byMetal: summary.byMetal.map(totals => ({ ...totals, value: null, gain: null })),
    };
    renderWithQuery(<MetalsCard currency="EUR" locale="en" />);

    const total = within(screen.getByTestId('metal-total-XAU'));
    // The value and the gain.
    expect(total.getAllByText('—')).toHaveLength(2);
    expect(total.queryByText(/€0\.00/)).toBeNull();
  });
});
