// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SubscriptionFilterSwitch } from './SubscriptionFilterSwitch';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ label: { value: 'Subscription receipts only' } }),
}));

it('turns the filter on and off', () => {
  const onChange = vi.fn();
  const { rerender } = render(<SubscriptionFilterSwitch checked={false} onChange={onChange} />);
  const control = screen.getByRole('switch', { name: 'Subscription receipts only' });
  fireEvent.click(control);
  expect(onChange).toHaveBeenLastCalledWith(true);

  rerender(<SubscriptionFilterSwitch checked onChange={onChange} />);
  fireEvent.click(control);
  expect(onChange).toHaveBeenLastCalledWith(false);
});
