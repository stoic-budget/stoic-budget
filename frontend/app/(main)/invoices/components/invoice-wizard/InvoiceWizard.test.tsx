// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateInvoiceInput } from '@/app/lib/invoices-api';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { selectOption } from '@/app/test/select';

/** Every dictionary read answers its own path, so assertions name keys, not translations. */
function dictionary(path: string[] = []): unknown {
  return new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === 'value' || key === Symbol.toPrimitive || key === 'toString') {
          const text = path.join('.');
          return key === 'value' ? text : () => text;
        }
        return dictionary([...path, String(key)]);
      },
    },
  );
}

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => dictionary(),
  useLocale: () => ({ locale: 'en' }),
}));

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));

const clientsList = vi.fn();
vi.mock('@/app/lib/invoices-api', () => ({
  clientsApi: { list: () => clientsList(), create: vi.fn() },
  invoicesApi: { lateFeeQuote: vi.fn() },
}));

vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: async () => [
    { id: 'vat19', name: 'VAT', rate: '19' },
    { id: 'vat7', name: 'Reduced', rate: '7' },
  ],
}));

import { InvoiceWizard } from './InvoiceWizard';
import { useInvoiceForm } from './useInvoiceForm';

function Harness({
  startAtReview = false,
  onSave,
}: {
  startAtReview?: boolean;
  onSave: (payload: CreateInvoiceInput) => void;
}) {
  const form = useInvoiceForm(true);
  return (
    <InvoiceWizard
      form={form}
      startAtReview={startAtReview}
      saving={false}
      onSave={() => onSave(form.buildPayload())}
    />
  );
}

const next = () => screen.getByRole('button', { name: 'next' });
const heading = () => screen.getByRole('heading', { level: 2 }).textContent;

async function pickClient(): Promise<void> {
  const trigger = await screen.findByRole('combobox');
  selectOption(trigger, 'Acme GmbH');
}

describe('InvoiceWizard', () => {
  beforeEach(() => {
    clientsList.mockResolvedValue([{ id: 'c1', name: 'Acme GmbH', paymentTermsDays: 30 }]);
  });

  it('asks for a client before anything else', async () => {
    renderWithQuery(<Harness onSave={vi.fn()} />);
    expect(heading()).toBe('client.title');
    expect(next()).toBeDisabled();
    await pickClient();
    expect(next()).toBeEnabled();
    fireEvent.click(next());
    expect(heading()).toBe('items.title');
  });

  it('offers to add the first client when there are none', async () => {
    clientsList.mockResolvedValue([]);
    renderWithQuery(<Harness onSave={vi.fn()} />);
    expect(await screen.findByText('client.empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'client.add' })).toBeInTheDocument();
  });

  it('holds the items step until every line says what it is for', async () => {
    renderWithQuery(<Harness onSave={vi.fn()} />);
    await pickClient();
    fireEvent.click(next());
    expect(next()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('detail.description'), {
      target: { value: 'Design work' },
    });
    expect(next()).toBeEnabled();
  });

  it('says on the line which figure has more than 2 decimals, and holds the step until it is fixed (#2079)', async () => {
    renderWithQuery(<Harness onSave={vi.fn()} />);
    await pickClient();
    fireEvent.click(next());
    fireEvent.change(screen.getByLabelText('detail.description'), {
      target: { value: 'Support hours' },
    });
    const quantity = screen.getByLabelText('detail.quantity');
    const price = screen.getByLabelText('detail.unitPrice');

    fireEvent.change(quantity, { target: { value: '0.333' } });
    expect(screen.getByRole('alert')).toHaveTextContent('items.quantityDecimals');
    expect(quantity).toHaveAttribute('aria-invalid', 'true');
    expect(quantity).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
    expect(price).not.toHaveAttribute('aria-invalid');
    expect(next()).toBeDisabled();

    fireEvent.change(quantity, { target: { value: '0.25' } });
    fireEvent.change(price, { target: { value: '1.234' } });
    expect(screen.getByRole('alert')).toHaveTextContent('items.unitPriceDecimals');
    expect(price).toHaveAttribute('aria-invalid', 'true');
    expect(price).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
    expect(quantity).not.toHaveAttribute('aria-invalid');
    expect(quantity).not.toHaveAttribute('aria-describedby');
    expect(next()).toBeDisabled();

    fireEvent.change(price, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'items.discount' }));
    fireEvent.change(screen.getByLabelText('lineAdjustment'), { target: { value: '-12.345' } });
    expect(screen.getByRole('alert')).toHaveTextContent('items.adjustmentDecimals');
    expect(next()).toBeDisabled();

    fireEvent.change(screen.getByLabelText('lineAdjustment'), { target: { value: '-12.5' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it('asks for a quantity when it is emptied or zero, instead of sending it (#2079)', async () => {
    renderWithQuery(<Harness onSave={vi.fn()} />);
    await pickClient();
    fireEvent.click(next());
    fireEvent.change(screen.getByLabelText('detail.description'), {
      target: { value: 'Support hours' },
    });
    const quantity = screen.getByLabelText('detail.quantity');

    for (const value of ['', '0', '0.005']) {
      fireEvent.change(quantity, { target: { value } });
      expect(screen.getByRole('alert')).toHaveTextContent('items.quantityMissing');
      expect(quantity).toHaveAttribute('aria-invalid', 'true');
      expect(quantity).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
      expect(next()).toBeDisabled();
    }

    fireEvent.change(quantity, { target: { value: '0.01' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it('keeps "90.0" while a price with cents is typed, so 90.05 is not saved as 905', async () => {
    const onSave = vi.fn();
    renderWithQuery(<Harness startAtReview={false} onSave={onSave} />);
    await pickClient();
    fireEvent.click(next());
    fireEvent.change(screen.getByLabelText('detail.description'), {
      target: { value: 'Support hours' },
    });
    const quantity = screen.getByLabelText('detail.quantity') as HTMLInputElement;
    const price = screen.getByLabelText('detail.unitPrice') as HTMLInputElement;

    fireEvent.change(price, { target: { value: '90.0' } });
    expect(price.value).toBe('90.0');
    fireEvent.change(price, { target: { value: '90.05' } });
    fireEvent.change(quantity, { target: { value: '1.0' } });
    expect(quantity.value).toBe('1.0');
    fireEvent.change(quantity, { target: { value: '1.05' } });

    expect(price.value).toBe('90.05');
    expect(quantity.value).toBe('1.05');
    fireEvent.click(next());
    fireEvent.click(next());
    fireEvent.click(next());
    fireEvent.click(screen.getByRole('button', { name: 'skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'saveDraft' }));
    const payload = onSave.mock.calls[0][0] as CreateInvoiceInput;
    expect(payload.lineItems[0]).toMatchObject({ quantity: 1.05, unitPrice: 90.05 });
  });

  it('drops the starting zero when a price is typed after it, as before', async () => {
    renderWithQuery(<Harness startAtReview={false} onSave={vi.fn()} />);
    await pickClient();
    fireEvent.click(next());
    const price = screen.getByLabelText('detail.unitPrice') as HTMLInputElement;

    fireEvent.change(price, { target: { value: '0100' } });
    expect(price.value).toBe('100');
    fireEvent.change(price, { target: { value: '090.05' } });
    expect(price.value).toBe('90.05');
    fireEvent.change(price, { target: { value: '0.05' } });
    expect(price.value).toBe('0.05');
  });

  it('saves what the steps collected, with one tax rate on every line', async () => {
    const onSave = vi.fn();
    renderWithQuery(<Harness onSave={onSave} />);
    await pickClient();
    fireEvent.click(next());

    fireEvent.change(screen.getByLabelText('detail.description'), {
      target: { value: 'Design work' },
    });
    fireEvent.change(screen.getByLabelText('detail.unitPrice'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'items.addLine' }));
    fireEvent.change(screen.getAllByLabelText('detail.description')[1], {
      target: { value: 'Hosting' },
    });
    fireEvent.click(next());

    expect(heading()).toBe('tax.title');
    fireEvent.click(screen.getByRole('radio', { name: /tax\.inclusiveTitle/ }));
    selectOption(screen.getByRole('combobox', { name: 'detail.taxRate' }), 'VAT (19%)');
    fireEvent.click(next());

    expect(heading()).toBe('dates.title');
    fireEvent.click(next());
    expect(heading()).toBe('extras.title');
    fireEvent.click(screen.getByRole('button', { name: 'skip' }));

    expect(heading()).toBe('review.title');
    fireEvent.click(screen.getByRole('button', { name: 'saveDraft' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const payload = onSave.mock.calls[0][0] as CreateInvoiceInput;
    expect(payload).toMatchObject({
      clientId: 'c1',
      pricesIncludeTax: true,
      lineItems: [
        { description: 'Design work', quantity: 1, unitPrice: 100, taxRateId: 'vat19' },
        { description: 'Hosting', quantity: 1, unitPrice: 0, taxRateId: 'vat19' },
      ],
    });
    // The client's 30-day terms set the due date.
    const days =
      (Date.parse(payload.dueDate) - Date.parse(payload.issueDate)) / (24 * 60 * 60 * 1000);
    expect(days).toBe(30);
  });

  it('opens a saved draft on the review and returns there after an edit', async () => {
    renderWithQuery(<Harness startAtReview onSave={vi.fn()} />);
    expect(heading()).toBe('review.title');
    fireEvent.click(screen.getByRole('button', { name: 'edit: review.dates' }));
    expect(heading()).toBe('dates.title');
    fireEvent.click(screen.getByRole('button', { name: 'backToReview' }));
    await waitFor(() => expect(heading()).toBe('review.title'));
  });
});
