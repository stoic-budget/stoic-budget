// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { ImportWizardDialog } from './ImportWizardDialog';

const run = vi.hoisted(() => vi.fn());

vi.mock('./import-wizard-api', async original => ({
  ...(await original<typeof import('./import-wizard-api')>()),
  suggestImport: vi.fn().mockResolvedValue(null),
  runEntityImport: run,
}));
vi.mock('./useSavedMapping', () => ({
  useSavedMapping: () => ({
    savedId: 'mapping-1',
    lookUp: vi.fn().mockResolvedValue({ date: 0, amount: 1, merchant: 2 }),
    remember: vi.fn(),
    forget: vi.fn(),
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'USD' } }),
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary(), useLocale: () => ({ locale: 'en' }) };
});

const rows = [
  ['Date', 'Amount', 'Merchant'],
  ['2026-03-02', '-12.50', 'ACME Store'],
];

describe('ImportWizardDialog currency', () => {
  it('previews in the currency picked from the drawer', async () => {
    run.mockResolvedValue({
      batchId: null,
      target: 'transactions',
      dryRun: true,
      counts: { created: 1, updated: 0, skipped: 0, errors: 0 },
      rows: [],
      createdIds: [],
    });
    renderWithQuery(<ImportWizardDialog isOpen onClose={vi.fn()} rows={rows} />);

    fireEvent.click(await screen.findByRole('textbox', { name: /currencyLabel/ }));
    const [euro] = await screen.findAllByRole('button', { name: /EUR/ });
    fireEvent.click(euro);

    await waitFor(
      () => expect(run.mock.calls.at(-1)?.[0].options).toMatchObject({ currency: 'EUR' }),
      { timeout: 3000 },
    );
  });
});
