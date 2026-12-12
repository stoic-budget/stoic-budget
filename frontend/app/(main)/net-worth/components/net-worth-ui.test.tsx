// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WholeMoney } from './net-worth-ui';

describe('WholeMoney', () => {
  it('shows a dash for a total the server withheld for want of an exchange rate', () => {
    render(<WholeMoney value={null} currency="EUR" locale="en" />);

    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows whole units otherwise', () => {
    render(<WholeMoney value={1234.56} currency="EUR" locale="en" />);

    expect(screen.getByText(/1,235/)).toBeInTheDocument();
  });
});
