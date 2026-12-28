import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebhookEventPicker } from './WebhookEventPicker';

// What the build adds; empty as in the open-source build unless a test fills it.
const features = vi.hoisted(() => new Set<string>());
vi.mock('@/app/extensions/slots', () => ({ EXTENSION_FEATURES: features }));

describe('WebhookEventPicker', () => {
  beforeEach(() => features.clear());

  it('offers every event of the contract, grouped', () => {
    render(<WebhookEventPicker selected={[]} onToggle={vi.fn()} />);

    // The two tax events come from the paid edition, so they are not offered here.
    expect(screen.getAllByRole('checkbox')).toHaveLength(13);
    expect(screen.queryByRole('group', { name: 'Taxes' })).not.toBeInTheDocument();
    const payables = screen.getByRole('group', { name: 'Bills and invoices' });
    expect(within(payables).getAllByRole('checkbox')).toHaveLength(4);
    expect(within(payables).getByLabelText('Invoice Paid')).toBeInTheDocument();
  });

  it('shows the chosen events checked and reports a toggle', () => {
    const onToggle = vi.fn();
    render(<WebhookEventPicker selected={['budget.exceeded']} onToggle={onToggle} />);

    expect(screen.getByLabelText('Budget Exceeded')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Transactions Imported'));
    expect(onToggle).toHaveBeenCalledWith('transactions.imported');
  });

  it('offers an edition event once it is built in, and keeps one already picked', () => {
    features.add('tax-threshold');
    const { unmount } = render(<WebhookEventPicker selected={[]} onToggle={vi.fn()} />);
    expect(screen.getByLabelText('Tax Threshold Reached')).toBeInTheDocument();
    expect(screen.queryByLabelText('Tax Deadline Upcoming')).not.toBeInTheDocument();
    unmount();

    features.clear();
    render(<WebhookEventPicker selected={['tax.deadline.upcoming']} onToggle={vi.fn()} />);
    expect(screen.getByLabelText('Tax Deadline Upcoming')).toBeChecked();
  });
});
