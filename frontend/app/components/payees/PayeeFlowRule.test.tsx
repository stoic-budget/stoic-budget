// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { PayeeFlowRuleSection, PayeeFlowRuleSwitch } from './PayeeFlowRule';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: vi.fn() }));
vi.mock('react-hot-toast', () => {
  const toastFn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: toastFn };
});

const PAYEE = 'payee-coffee-shop';
const rule = (fields: Record<string, unknown> = {}) =>
  apiResponse({ countsAsFlow: false, isAddress: true, willChange: 3, ...fields });

describe('PayeeFlowRuleSwitch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.put.mockResolvedValue(apiResponse({ updated: 3 }));
  });

  it('says how many past transfers change before it counts every transfer to the address', async () => {
    api.get.mockResolvedValue(rule());
    renderWithQuery(<PayeeFlowRuleSwitch payeeId={PAYEE} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Count all transfers with this address' }));
    expect(screen.getByText('Past transfers that change: 3')).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Count them' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(`/payees/${PAYEE}/counts-as-flow`, { countsAsFlow: true }),
    );
  });

  it('changes nothing when the question is cancelled', async () => {
    api.get.mockResolvedValue(rule());
    renderWithQuery(<PayeeFlowRuleSwitch payeeId={PAYEE} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Count all transfers with this address' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(api.put).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Count all transfers with this address' })).toBeTruthy();
  });

  it('stops counting them when the rule is on', async () => {
    api.get.mockResolvedValue(rule({ countsAsFlow: true, willChange: 2 }));
    renderWithQuery(<PayeeFlowRuleSwitch payeeId={PAYEE} />);

    expect(await screen.findByText('Every transfer with this address counts as income or spending.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop counting them' }));
    expect(screen.getByText('Past transfers that change: 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop counting them' }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(`/payees/${PAYEE}/counts-as-flow`, { countsAsFlow: false }),
    );
  });

  it('shows nothing for a payee that is no crypto address', async () => {
    api.get.mockResolvedValue(rule({ isAddress: false, willChange: 0 }));
    const { container } = renderWithQuery(<PayeeFlowRuleSection payeeId={PAYEE} />);

    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
