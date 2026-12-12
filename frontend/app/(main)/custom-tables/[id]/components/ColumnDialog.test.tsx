// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ColumnDraft } from '../hooks/useColumnEditor';
import { ColumnDialog, type ColumnDialogLabels } from './ColumnDialog';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary(), useLocale: () => ({ locale: 'en' }) };
});

const labels = { currency: 'Currency', types: {} } as unknown as ColumnDialogLabels;

function Dialog({ onSave }: { onSave: () => void }) {
  const [draft, setDraft] = useState<ColumnDraft>({
    title: 'Price',
    type: 'currency',
    currency: 'USD',
    precision: '2',
    format: 'plain',
    expression: '',
    options: [],
    targetTableId: '',
    isRequired: false,
    isUnique: false,
  });
  return (
    <ColumnDialog
      state={{ mode: 'add' }}
      draft={draft}
      setDraft={setDraft}
      saving={false}
      tableId="t1"
      columns={[]}
      relationTargets={[]}
      onSave={onSave}
      onClose={vi.fn()}
      labels={labels}
    />
  );
}

describe('ColumnDialog currency', () => {
  it('takes the code from the drawer and saves nothing by itself', async () => {
    const onSave = vi.fn();
    render(<Dialog onSave={onSave} />);
    const field = screen.getByLabelText('Currency') as HTMLInputElement;

    expect(field).toHaveAttribute('readonly');
    fireEvent.click(field);
    fireEvent.click((await screen.findAllByRole('button', { name: /^EUR/ }))[0]);

    expect(field.value).toMatch(/^EUR/);
    expect(onSave).not.toHaveBeenCalled();
  });
});
