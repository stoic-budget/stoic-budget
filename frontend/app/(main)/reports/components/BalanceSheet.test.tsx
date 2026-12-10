// @vitest-environment jsdom
import { renderWithQuery } from '@/app/test/query-wrapper';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPut = vi.hoisted(() => vi.fn());
const uiLocale = vi.hoisted(() => ({ value: 'kk' }));

vi.mock('../../../lib/api', () => ({
  default: {
    get: apiGet,
    post: apiPost,
    put: apiPut,
  },
}));

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    loading: { value: 'Loading' },
    labels: {
      assets: { value: 'Actifs' },
      liabilities: { value: 'Passifs' },
      asOfNow: { value: 'Maintenant' },
      asOfDate: { value: 'A la date' },
      savingBalance: { value: 'Enregistrement...' },
      balanceSaved: { value: 'Balance enregistree' },
      exportBalance: { value: 'Exporter le bilan' },
      exportExcel: { value: 'Excel localise' },
      exportPdf: { value: 'PDF localise' },
      balanceDifference: { value: 'Difference' },
      loadingEllipsis: { value: 'Chargement...' },
      noData: { value: 'Pas de donnees' },
      refresh: { value: 'Actualiser' },
    },
    missingRatesAction: { value: 'Set a rate' },
    errors: {
      loadReport: { value: 'Erreur de chargement' },
    },
  }),
  useLocale: () => ({ locale: uiLocale.value }),
}));

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1' } }),
}));

// Imported once at collection: a dynamic import inside a test spends its
// timeout on the module graph and, timing out, renders into the next test.
import BalanceSheet from './BalanceSheet';

describe('BalanceSheet', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiPut.mockReset();
    uiLocale.value = 'kk';
  });

  it('asks for the sheet in a language the report has, not the UI locale as is', async () => {
    // The API takes ru, en or kk and answers 400 to anything else.
    uiLocale.value = 'de';
    apiGet.mockResolvedValueOnce({
      data: {
        date: '2026-04-02',
        currency: 'EUR',
        assets: { total: 0, sections: [] },
        liabilities: { total: 0, sections: [] },
        difference: 0,
        isBalanced: true,
        missingRates: [],
        missing: [],
        personalLayoutAvailable: false,
        profile: 'business',
      },
    });

    renderWithQuery(<BalanceSheet />);

    await waitFor(() => {
      expect(apiGet).toHaveBeenCalledWith('/reports/balance/sheet', {
        params: { locale: 'en' },
        signal: expect.any(AbortSignal),
      });
    });
  });

  it('passes locale to sheet and export API calls', async () => {
    apiGet.mockResolvedValueOnce({
      data: {
        date: '2026-04-02',
        currency: 'KZT',
        assets: { total: 100, sections: [] },
        liabilities: { total: 100, sections: [] },
        difference: 0,
        isBalanced: true,
        missingRates: [],
        missing: [],
        personalLayoutAvailable: false,
        profile: 'business',
      },
    });
    apiPost.mockResolvedValueOnce({
      data: new Blob(['sheet']),
      headers: {
        'content-disposition': 'attachment; filename="balance-sheet-2026-04-02.xlsx"',
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
    });

    const createObjectUrl = vi.fn(() => 'blob:balance');
    const revokeObjectUrl = vi.fn();
    // Only the two statics: replacing URL itself breaks everything that constructs one.
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrl, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrl, configurable: true });

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName === 'a') {
        Object.defineProperty(element, 'click', { value: vi.fn() });
      }
      return element;
    }) as typeof document.createElement);

    renderWithQuery(<BalanceSheet />);

    await waitFor(() => {
      expect(apiGet).toHaveBeenNthCalledWith(1, '/reports/balance/sheet', {
        params: { locale: 'kk' },
        signal: expect.any(AbortSignal),
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Exporter le bilan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Excel localise' }));

    // Exports go through the shared template endpoint so they land in report history.
    await waitFor(() => {
      expect(apiPost).toHaveBeenCalledWith(
        '/reports/generate',
        {
          templateId: 'balance-sheet',
          dateFrom: '2026-04-02',
          dateTo: '2026-04-02',
          format: 'excel',
          locale: 'kk',
        },
        { responseType: 'blob' },
      );
    });
  });

  it('shows a dash for a computed line the server could not add up', async () => {
    uiLocale.value = 'en';
    const cash = {
      id: 'cash',
      code: 'ASSET_CASH',
      name: 'Cash',
      nameEn: 'Cash',
      nameKk: null,
      accountType: 'asset',
      isEditable: false,
      isAutoComputed: true,
      isExpandable: false,
      amount: null,
      entered: null,
      children: [],
      position: 1,
    };
    apiGet.mockResolvedValue({
      data: {
        date: '2026-04-02',
        currency: 'EUR',
        assets: { total: null, sections: [cash, { ...cash, id: 'bank', amount: 40 }] },
        liabilities: { total: null, sections: [] },
        difference: null,
        isBalanced: true,
        missingRates: ['CHF'],
        missing: [],
        personalLayoutAvailable: false,
        profile: 'home',
      },
    });

    renderWithQuery(<BalanceSheet />);

    expect(await screen.findByText(/CHF/)).toBeTruthy();
    // The line with every rate keeps its figure; the other is a dash.
    expect(screen.getByText(/40/)).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('shows a typed value with no rate in its own currency, and saves only an edit, in it', async () => {
    uiLocale.value = 'en';
    const typed = {
      id: 'car',
      code: 'ASSET_FIXED',
      name: 'Fixed assets',
      nameEn: 'Fixed assets',
      nameKk: null,
      accountType: 'asset',
      isEditable: true,
      isAutoComputed: false,
      isExpandable: false,
      amount: null,
      entered: { amount: 500, currency: 'XTS' },
      children: [],
      position: 1,
    };
    apiGet.mockResolvedValue({
      data: {
        date: '2026-04-02',
        currency: 'EUR',
        assets: { total: null, sections: [typed] },
        liabilities: { total: null, sections: [] },
        difference: null,
        isBalanced: true,
        missingRates: ['XTS'],
        missing: [],
        personalLayoutAvailable: false,
        profile: 'home',
      },
    });
    apiPut.mockResolvedValue({ data: {} });
    const errors = vi.spyOn(console, 'error');

    renderWithQuery(<BalanceSheet />);

    const field = (await screen.findByLabelText('Fixed assets (XTS)')) as HTMLInputElement;
    await waitFor(() => expect(field.value).toBe('500.00'));
    expect(errors).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(apiPut).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: '600' } });
    fireEvent.blur(field);
    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith('/reports/balance/snapshot', {
        accountId: 'car',
        amount: 600,
        date: undefined,
        currency: 'XTS',
      }),
    );
  });
});
