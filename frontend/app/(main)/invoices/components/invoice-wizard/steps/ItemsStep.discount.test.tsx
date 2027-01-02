// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';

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

vi.mock('@/app/lib/invoices-api', () => ({
  clientsApi: { list: async () => [], create: vi.fn() },
  invoicesApi: { lateFeeQuote: vi.fn() },
}));

vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: async () => [] }));

import { useInvoiceForm } from '../useInvoiceForm';
import { ItemsStep } from './ItemsStep';

/** A reopened draft: its line already carries a 10% discount, so the field shows without a click. */
function SavedDiscount() {
  const form = useInvoiceForm(true);
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    form.updateLine(0, { description: 'Design work', unitPrice: 100, adjustmentPercent: 10 });
  });
  return <ItemsStep form={form} />;
}

describe('ItemsStep line discount', () => {
  it('keeps a saved discount field open while its figure is retyped', async () => {
    renderWithQuery(<SavedDiscount />);
    const field = (await screen.findByLabelText('lineAdjustment')) as HTMLInputElement;
    expect(field.value).toBe('10');

    // Clearing the old figure to type a new one must not swap the field for the link.
    fireEvent.change(field, { target: { value: '' } });
    const after = screen.getByLabelText('lineAdjustment') as HTMLInputElement;
    fireEvent.change(after, { target: { value: '15' } });

    expect((screen.getByLabelText('lineAdjustment') as HTMLInputElement).value).toBe('15');
    expect(screen.queryByRole('button', { name: 'items.discount' })).not.toBeInTheDocument();
  });
});
