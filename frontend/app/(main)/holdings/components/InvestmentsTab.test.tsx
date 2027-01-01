// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvestmentsTab } from './InvestmentsTab';

const investments = vi.hoisted(() => ({
  accounts: [] as Array<{ id: string }>,
  isPending: false,
  error: false,
  saving: false,
  createAccount: vi.fn(),
  reload: vi.fn(),
}));
const wizard = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock('@/app/(main)/net-worth/hooks/useInvestments', () => ({
  useInvestments: () => investments,
}));
vi.mock('@/app/(main)/net-worth/hooks/useMetals', () => ({
  useMetals: () => ({ saving: false, addLot: vi.fn() }),
}));
vi.mock('@/app/(main)/net-worth/components/AllocationMixCard', () => ({
  AllocationMixCard: () => <div data-testid="mix" />,
}));
vi.mock('@/app/(main)/net-worth/components/InvestmentsCard', () => ({
  InvestmentsCard: () => <div data-testid="investments" />,
}));
vi.mock('@/app/(main)/net-worth/components/AddLotDialog', () => ({
  AddLotDialog: ({ open, onAdd }: { open: boolean; onAdd: (input: unknown) => unknown }) =>
    open ? (
      <button type="button" onClick={() => onAdd({})}>
        save lot
      </button>
    ) : null,
}));
vi.mock('@/app/(main)/net-worth/components/AddAccountDialog', () => ({
  AddAccountDialog: ({
    open,
    onCreate,
    onClose,
  }: {
    open: boolean;
    onCreate: (name: string, kind: string) => Promise<unknown>;
    onClose: () => void;
  }) =>
    open ? (
      <button
        type="button"
        onClick={async () => {
          await onCreate('ACME Broker', 'investment');
          onClose();
        }}
      >
        create account
      </button>
    ) : null,
}));
vi.mock('@/app/components/import-wizard/ImportWizardDialog', () => ({
  ImportWizardDialog: (props: Record<string, unknown>) => {
    wizard.props = props;
    return <div data-testid="wizard" />;
  },
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useIntlayer: () => autoDictionary({}) };
});

const show = () =>
  render(<InvestmentsTab currency="USD" locale="en" onMetalAdded={() => undefined} />);

describe('InvestmentsTab', () => {
  beforeEach(() => {
    investments.accounts = [];
    investments.error = false;
    investments.createAccount.mockReset().mockResolvedValue({ id: 'account-1' });
    wizard.props = null;
  });

  it('offers the ways to start while there is no account', () => {
    show();
    expect(screen.getByTestId('holdings-start')).toBeInTheDocument();
    expect(screen.queryByTestId('investments')).toBeNull();
    // Metals held without an account keep their mix.
    expect(screen.getByTestId('mix')).toBeInTheDocument();
  });

  it('goes to the metals once a lot is added from its card', async () => {
    const onMetalAdded = vi.fn();
    render(<InvestmentsTab currency="USD" locale="en" onMetalAdded={onMetalAdded} />);
    fireEvent.click(screen.getByRole('button', { name: /metals/i }));
    fireEvent.click(screen.getByRole('button', { name: 'save lot' }));
    await waitFor(() => expect(onMetalAdded).toHaveBeenCalled());
  });

  it('shows the accounts once there is one, and on a failed read', () => {
    investments.error = true;
    show();
    expect(screen.getByTestId('investments')).toBeInTheDocument();
    expect(screen.queryByTestId('holdings-start')).toBeNull();
  });

  it('makes the account for a picked statement, then imports into it', async () => {
    const file = new File(['x'], 'trades.csv');
    const view = show();
    fireEvent.change(screen.getByTestId('holdings-statement-input'), {
      target: { files: [file] },
    });
    expect(screen.queryByTestId('wizard')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'create account' }));
    await waitFor(() => expect(screen.getByTestId('wizard')).toBeInTheDocument());
    expect(wizard.props).toMatchObject({
      file,
      fixedTarget: 'trades',
      account: { id: 'account-1', currency: 'USD', investment: true },
    });

    // The account now exists, and the import stays open over the list.
    investments.accounts = [{ id: 'account-1' }];
    view.rerender(
      <InvestmentsTab currency="USD" locale="en" onMetalAdded={() => undefined} />,
    );
    expect(screen.getByTestId('investments')).toBeInTheDocument();
    expect(screen.getByTestId('wizard')).toBeInTheDocument();
  });
});
