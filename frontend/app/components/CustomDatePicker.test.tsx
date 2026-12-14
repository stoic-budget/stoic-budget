// @vitest-environment jsdom
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { fireEvent, render, screen } from '@testing-library/react';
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
});
