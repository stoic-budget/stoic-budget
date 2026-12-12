// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AmountFilterScreen } from './FilterInputScreens';
import type { StatementFilters } from './statement-filters';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ min: 'min', max: 'max' }),
  useLocale: () => ({ locale: 'en' }),
}));

const seen: Array<number | null> = [];

function Screen({ amountMin = null }: { amountMin?: number | null }) {
  const [filters, setFilters] = useState({ amountMin, amountMax: null } as StatementFilters);
  seen.push(filters.amountMin);
  return (
    <AmountFilterScreen
      filters={filters}
      labels={{} as never}
      inputStyle={{}}
      onUpdateFilters={next => setFilters(current => ({ ...current, ...next }))}
    />
  );
}

const minField = () => screen.getAllByPlaceholderText('0')[0] as HTMLInputElement;
const type = (text: string) => {
  for (let end = 1; end <= text.length; end += 1) {
    const typed = minField().value + text[end - 1];
    fireEvent.change(minField(), { target: { value: typed } });
  }
};

describe('typing an amount bound with decimals', () => {
  it.each([
    ['12.5', 12.5],
    ['0.5', 0.5],
    ['100.05', 100.05],
    ['12,5', 12.5],
    ['1,000', 1000],
    ['45', 45],
  ])('keeps "%s" in the field and filters by %s', (text, amount) => {
    render(<Screen />);
    type(text);

    expect(minField().value).toBe(text);
    expect(seen.at(-1)).toBe(amount);
  });

  it('shows a bound that was set before, and clears with the field', () => {
    render(<Screen amountMin={7.5} />);
    expect(minField().value).toBe('7.5');

    fireEvent.change(minField(), { target: { value: '' } });
    expect(seen.at(-1)).toBeNull();
  });
});
