// @vitest-environment jsdom
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import CustomDatePicker from './CustomDatePicker';

describe('CustomDatePicker', () => {
  it('empties a date that may be left out', () => {
    const onChange = vi.fn();
    render(
      <LocalizationProvider dateAdapter={AdapterDateFns}>
        <CustomDatePicker value="2027-06-30" onChange={onChange} clearable />
      </LocalizationProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));

    expect(onChange).toHaveBeenCalledWith('');
  });

  const renderClearable = () => {
    const onChange = vi.fn();
    render(
      <LocalizationProvider dateAdapter={AdapterDateFns}>
        <CustomDatePicker value="2027-06-30" onChange={onChange} clearable />
        <button type="button">Save</button>
      </LocalizationProvider>,
    );
    return onChange;
  };
  const erase = async (name: string) => {
    const section = screen.getByRole('spinbutton', { name });
    await act(async () => {
      section.focus();
      fireEvent.click(section);
    });
    await act(async () => {
      fireEvent.keyDown(section, { key: 'Backspace' });
      fireEvent.input(section, { target: { textContent: '' } });
    });
  };
  const leave = () => act(async () => screen.getByRole('button', { name: 'Save' }).focus());
  const shown = () => screen.getAllByRole('spinbutton').map(section => section.textContent);

  it('does not report a half-erased date as emptied', async () => {
    const onChange = renderClearable();

    await erase('Month');
    await leave();

    expect(shown()).toEqual(['MM', '30', '2027']);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports a date erased part by part once focus leaves', async () => {
    const onChange = renderClearable();

    for (const name of ['Month', 'Day', 'Year']) {
      await erase(name);
    }
    await leave();

    expect(onChange).toHaveBeenCalledWith('');
  });
});
