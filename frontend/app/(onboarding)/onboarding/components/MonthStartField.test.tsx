// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MonthStartField } from './MonthStartField';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    label: { value: 'When does your month start?' },
    first: { value: 'On the 1st' },
    payday: { value: "I'm paid on a set day" },
    lastBusinessDay: { value: 'On the last business day' },
    dayLabel: { value: 'Payday (day of the month)' },
    dayInvalid: { value: 'Enter a day from 1 to 31.' },
    hint: { value: 'You can change it later.' },
  }),
}));

function choose(name: string) {
  fireEvent.mouseDown(screen.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name }));
}

describe('MonthStartField', () => {
  it('starts on the 1st and asks for a day only for a payday', () => {
    render(<MonthStartField value={undefined} onChange={vi.fn()} />);
    expect(screen.getByRole('combobox').textContent).toContain('On the 1st');
    expect(screen.queryByLabelText('Payday (day of the month)')).toBeNull();
  });

  it('writes a payday as a day of the month, 28 first', () => {
    const onChange = vi.fn();
    render(<MonthStartField value={undefined} onChange={onChange} />);
    choose("I'm paid on a set day");
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'day', day: 28 });

    fireEvent.change(screen.getByLabelText('Payday (day of the month)'), { target: { value: '25' } });
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'day', day: 25 });
  });

  it('falls back to the 1st and says so when the day is not 1 to 31', () => {
    const onChange = vi.fn();
    render(<MonthStartField value={undefined} onChange={onChange} />);
    choose("I'm paid on a set day");
    fireEvent.change(screen.getByLabelText('Payday (day of the month)'), { target: { value: '32' } });

    expect(onChange).toHaveBeenLastCalledWith({ kind: 'day', day: 1 });
    expect(screen.getByRole('alert').textContent).toBe('Enter a day from 1 to 31.');
  });

  it('offers the last business day', () => {
    const onChange = vi.fn();
    render(<MonthStartField value={undefined} onChange={onChange} />);
    choose('On the last business day');
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'last_business_day' });
  });
});
