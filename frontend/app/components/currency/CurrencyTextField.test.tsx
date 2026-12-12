// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CurrencyTextField } from './CurrencyTextField';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary(), useLocale: () => ({ locale: 'en' }) };
});

const euro = async () => (await screen.findAllByRole('button', { name: /^EUR/ }))[0];
const field = () => screen.getByRole('textbox', { name: 'Currency' });

describe('CurrencyTextField', () => {
  it('cannot be typed into, and hands over the code picked in the drawer', async () => {
    const onChange = vi.fn();
    render(<CurrencyTextField label="Currency" value="USD" onChange={onChange} />);

    expect(field()).toHaveAttribute('readonly');
    fireEvent.click(field());
    fireEvent.click(await euro());

    expect(onChange).toHaveBeenCalledWith('EUR');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^EUR/ })).toBeNull());
  });

  it.each(['Enter', ' '])('opens the drawer on the %j key', async key => {
    render(<CurrencyTextField label="Currency" value="USD" onChange={vi.fn()} />);
    fireEvent.keyDown(field(), { key });
    expect(await euro()).toBeInTheDocument();
  });

  it('offers "no currency" only where empty is a valid choice', async () => {
    const onChange = vi.fn();
    render(
      <CurrencyTextField label="Currency" value="USD" noneLabel="Any" onChange={onChange} />,
    );
    fireEvent.click(field());
    fireEvent.click(await screen.findByRole('button', { name: 'Any' }));
    expect(onChange).toHaveBeenCalledWith('');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Any' })).toBeNull());
  });

  // A label resting inside an empty field slides up on mousedown and swallows the click.
  it('keeps the label up and names the empty choice when there is no currency', () => {
    const label = () => screen.getByText('Currency', { selector: 'label' });
    const { rerender } = render(
      <CurrencyTextField label="Currency" value="" onChange={vi.fn()} />,
    );
    expect(label()).toHaveAttribute('data-shrink', 'true');

    rerender(<CurrencyTextField label="Currency" value="" noneLabel="Any" onChange={vi.fn()} />);
    expect(field()).toHaveValue('Any');
  });

  it('does not open while disabled', () => {
    render(<CurrencyTextField label="Currency" value="USD" disabled onChange={vi.fn()} />);
    fireEvent.click(field());
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(screen.queryByRole('button', { name: /^EUR/ })).toBeNull();
  });
});
