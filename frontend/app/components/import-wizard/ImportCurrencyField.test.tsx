// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ImportCurrencyField } from './ImportCurrencyField';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary(), useLocale: () => ({ locale: 'en' }) };
});

describe('ImportCurrencyField', () => {
  it('cannot be typed into, and hands over the code picked in the drawer', async () => {
    const onChange = vi.fn();
    render(<ImportCurrencyField label="Currency" value="USD" onChange={onChange} />);

    const field = screen.getByRole('textbox', { name: 'Currency' });
    expect(field).toHaveAttribute('readonly');
    fireEvent.click(field);
    const [euro] = await screen.findAllByRole('button', { name: /EUR/ });
    fireEvent.click(euro);

    expect(onChange).toHaveBeenCalledWith('EUR');
    await waitFor(() => expect(screen.queryByRole('button', { name: /EUR/ })).toBeNull());
  });

  it.each(['Enter', ' '])('opens the drawer on the %j key', async key => {
    render(<ImportCurrencyField label="Currency" value="USD" onChange={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Currency' }), { key });
    expect(await screen.findAllByRole('button', { name: /EUR/ })).not.toHaveLength(0);
  });
});
