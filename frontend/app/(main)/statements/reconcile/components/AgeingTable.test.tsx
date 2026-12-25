// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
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

  it('names each currency converted into the workspace one with the rate used and its day', () => {
    const gbp = { currency: 'GBP', rate: 1.25, rateDate: '2026-06-28' };
    const usd = { currency: 'USD', rate: 0.92, rateDate: '2026-12-25' };
    render(
      <AgeingTable ageing={[row(753.62, 753.62)]} money={money} currency="EUR" convertedRates={[gbp, usd]} />,
    );

    const day = (date: string) =>
      formatStoredDateWithOptions(date, { day: 'numeric', month: 'short', year: 'numeric' });
    expect(day(gbp.rateDate)).toContain('2026');
    expect(
      screen.getByText(`In EUR; converted: GBP at 1.25 (${day(gbp.rateDate)}), USD at 0.92 (${day(usd.rateDate)})`),
    ).toBeInTheDocument();
    expect(screen.queryByText(/today/)).toBeNull();
  });

  it('says nothing about conversion when every bill is in the workspace currency', () => {
    render(<AgeingTable ageing={[row(150, 150)]} money={money} currency="EUR" convertedRates={[]} />);

    expect(screen.queryByText(/converted/)).toBeNull();
  });

  it('says nothing about conversion when the server sends no rates', () => {
    render(<AgeingTable ageing={[row(150, 150)]} money={money} currency="EUR" />);

    expect(screen.queryByText(/converted/)).toBeNull();
  });
});
