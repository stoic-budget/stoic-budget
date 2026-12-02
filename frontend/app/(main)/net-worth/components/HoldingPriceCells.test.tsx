import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { InvestmentHolding } from '../hooks/useInvestments';
import { HoldingPriceCells } from './HoldingPriceCells';

const holding = (overrides: Partial<InvestmentHolding>): InvestmentHolding =>
  ({
    id: 'h1',
    symbol: 'ACME',
    name: 'ACME Corp',
    price: 10,
    priceCurrency: 'JPY',
    priceSource: 'manual',
    pricedAt: '2026-11-30T06:00:00Z',
    value: 0,
    ...overrides,
  }) as InvestmentHolding;

const renderCells = (h: InvestmentHolding) =>
  render(
    <table>
      <tbody>
        <tr>
          <HoldingPriceCells holding={h} locale="en" money={value => `EUR ${value}`} />
        </tr>
      </tbody>
    </table>,
  );

describe('HoldingPriceCells', () => {
  it('shows a dash, not a zero, for a holding with no exchange rate (#1218)', () => {
    renderCells(holding({ noRate: true }));
    const cells = screen.getAllByRole('cell');
    expect(cells[1].textContent).toBe('—');
  });

  it('shows the value of a holding that has a rate', () => {
    renderCells(holding({ value: 80 }));
    expect(screen.getAllByRole('cell')[1].textContent).toBe('EUR 80');
  });
});
