// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountStatement } from '@/app/lib/contracts';
import { UploadedStatementAccountPrompt } from './UploadedStatementAccountPrompt';

const STATEMENT: AccountStatement = {
  id: 'st-1',
  fileName: 'acme-bank-2026-12.csv',
  bankName: 'ACME Bank',
  accountNumber: null,
  currency: 'EUR',
  dateFrom: '2026-12-01',
  dateTo: '2026-12-31',
  balanceStart: 100,
  balanceEnd: 200,
  transactionCount: 12,
  suggestedWalletId: null,
};

const prompt = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  attach: vi.fn(),
  later: vi.fn(),
  startCreating: vi.fn(),
}));

vi.mock('../hooks/useUploadedStatementPrompt', async importOriginal => ({
  ...(await importOriginal<typeof import('../hooks/useUploadedStatementPrompt')>()),
  useUploadedStatementPrompt: () => prompt.state,
}));
vi.mock('@/app/(main)/accounts/components/AccountFormDrawer', () => ({
  AccountFormDrawer: ({ open }: { open: boolean }) => (open ? <div>create drawer</div> : null),
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useLocale: () => ({ locale: 'en' }), useIntlayer: () => autoDictionary() };
});

const setState = (overrides: Record<string, unknown> = {}) => {
  prompt.state = {
    statement: STATEMENT,
    options: [{ id: 'w-1', name: 'Everyday EUR' }],
    saving: false,
    attach: prompt.attach,
    later: prompt.later,
    creating: null,
    startCreating: prompt.startCreating,
    stopCreating: vi.fn(),
    create: vi.fn(),
    ...overrides,
  };
};

describe('UploadedStatementAccountPrompt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setState();
  });

  it('asks which account the file is, naming the file and its period', () => {
    render(<UploadedStatementAccountPrompt />);

    expect(screen.getByRole('region', { name: 'title' })).toHaveTextContent('acme-bank-2026-12.csv');
    expect(screen.getByRole('region')).toHaveTextContent('EUR');
  });

  it('says nothing when no uploaded statement waits for an account', () => {
    setState({ statement: null });
    const { container } = render(<UploadedStatementAccountPrompt />);

    expect(container).toBeEmptyDOMElement();
  });

  it('keeps today’s behaviour on "decide later" and offers creating an account from the file', () => {
    render(<UploadedStatementAccountPrompt />);

    fireEvent.click(screen.getByRole('button', { name: 'noAccountOption' }));
    expect(prompt.later).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'addAccount' }));
    expect(prompt.startCreating).toHaveBeenCalled();
  });

  it('cannot link until an account is chosen', () => {
    render(<UploadedStatementAccountPrompt />);

    expect(screen.getByRole('button', { name: 'linkSave' })).toBeDisabled();
  });

  it('offers no picker when no account holds the statement’s currency', () => {
    setState({ options: [] });
    render(<UploadedStatementAccountPrompt />);

    expect(screen.queryByRole('button', { name: 'linkSave' })).toBeNull();
    expect(screen.getByRole('button', { name: 'addAccount' })).toBeInTheDocument();
  });
});
