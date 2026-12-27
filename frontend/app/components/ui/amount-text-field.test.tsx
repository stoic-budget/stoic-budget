// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AmountTextField, NumberAmountField, readFormAmount } from './amount-text-field';

/** The field inside a form that keeps the amount as a number, as budgets and goals do. */
function Form({ initial = 0, onValue = vi.fn() }: { initial?: number; onValue?: (v: number) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <NumberAmountField
        label="Limit"
        value={value}
        onChange={next => {
          setValue(next);
          onValue(next);
        }}
      />
      <button type="button" onClick={() => setValue(212)}>
        Use 212
      </button>
      <button type="button" onClick={() => setValue(168.6666)}>
        Use 168.6666
      </button>
    </>
  );
}

const field = () => screen.getByLabelText('Limit') as HTMLInputElement;

describe('readFormAmount', () => {
  it('reads a decimal comma as the decimal mark, as the manual expense does', () => {
    expect(readFormAmount('150,50')).toBe(150.5);
    expect(readFormAmount('150.50')).toBe(150.5);
    expect(readFormAmount('1.234,56')).toBe(1234.56);
    expect(readFormAmount('1,234.56')).toBe(1234.56);
    expect(readFormAmount('-20,50', 'EUR', true)).toBe(-20.5);
    expect(readFormAmount('1,2,3')).toBeNull();
  });

  it('refuses what reads two ways instead of guessing thousands', () => {
    expect(readFormAmount('1,500', 'EUR')).toBeNull();
    expect(readFormAmount('12.500', 'EUR')).toBeNull();
    // In a currency with fils three decimals are the amount itself.
    expect(readFormAmount('12.345', 'KWD')).toBe(12.345);
  });
});

describe('NumberAmountField', () => {
  it('keeps "150,50" as typed and reports 150.50, not 15050 (#1816)', () => {
    const onValue = vi.fn();
    render(<Form onValue={onValue} />);
    expect(field()).not.toHaveAttribute('type', 'number');
    expect(field()).toHaveAttribute('inputmode', 'decimal');

    fireEvent.change(field(), { target: { value: '150,' } });
    expect(field().value).toBe('150,');
    fireEvent.change(field(), { target: { value: '150,50' } });
    expect(field().value).toBe('150,50');
    expect(onValue).toHaveBeenLastCalledWith(150.5);
  });

  it('marks text it cannot read, says what to type and reports 0', () => {
    const onValue = vi.fn();
    render(<Form onValue={onValue} />);
    fireEvent.change(field(), { target: { value: '1,2,3' } });
    expect(field().value).toBe('1,2,3');
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field().getAttribute('aria-describedby')).toBeTruthy();
    expect(onValue).toHaveBeenLastCalledWith(0);
  });

  it('opens a stored figure finer than cents as it is stored, readable, without looping', () => {
    render(<Form initial={1234.567} />);
    expect(field().value).toBe('1234.5670');
    expect(field()).toHaveAttribute('aria-invalid', 'false');
    fireEvent.click(screen.getByText('Use 168.6666'));
    expect(field().value).toBe('168.6666');
  });

  it('does not mark a minus typed first in a field that takes withdrawals', () => {
    render(<AmountTextField label="Amount" value="-" onChange={vi.fn()} signed />);
    expect(screen.getByLabelText('Amount')).toHaveAttribute('aria-invalid', 'false');
  });

  it('shows a value set from outside', () => {
    render(<Form initial={150.5} />);
    expect(field().value).toBe('150.5');
    fireEvent.click(screen.getByText('Use 212'));
    expect(field().value).toBe('212');
  });
});
