// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgeingTable } from './AgeingTable';

const money = (value: number) => `$${value}`;
const row = (total: number | null, bucket: number | null) => ({
  direction: 'payable' as const,
  buckets: { current: bucket, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 },
  total,
  top: [],
});

describe('AgeingTable', () => {
  it('shows each bucket and the total in money', () => {
    render(<AgeingTable ageing={[row(150, 150)]} money={money} currency="EUR" />);

    expect(screen.getAllByText('$150')).toHaveLength(2);
  });

  it('shows a dash for a bucket and a total that a bill with no rate makes unknown', () => {
    render(<AgeingTable ageing={[row(null, null)]} money={money} currency="EUR" />);

    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('names the currency behind the dashes, with the way to set a rate', () => {
    render(<AgeingTable ageing={[row(null, null)]} money={money} currency="EUR" missingRates={['ZZQ']} />);

    expect(screen.getByRole('status').textContent).toContain('ZZQ');
    expect(screen.getByRole('link').getAttribute('href')).toContain('exchange-rates');
  });

  it('names the currencies converted into the workspace one, at today\'s rate', () => {
    render(
      <AgeingTable ageing={[row(725.76, 725.76)]} money={money} currency="EUR" convertedCurrencies={['GBP', 'USD']} />,
    );

    expect(screen.getByText("In EUR; GBP, USD converted at today's rate")).toBeInTheDocument();
  });

  it('says nothing about conversion when every bill is in the workspace currency', () => {
    render(<AgeingTable ageing={[row(150, 150)]} money={money} currency="EUR" convertedCurrencies={[]} />);

    expect(screen.queryByText(/converted/)).toBeNull();
  });
});
