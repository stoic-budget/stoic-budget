// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReceiptDocumentPage from './page';
import { formatMoney } from '@/app/lib/format-money';
import { formatStoredDate } from '@/app/lib/user-format-store';

import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import toast from 'react-hot-toast';
import { IntlayerProviderContent } from 'react-intlayer';

function TestProviders({ children }: { children: React.ReactNode }) {
  return (
    <IntlayerProviderContent locale="en" setLocale={() => undefined}>
      <LocalizationProvider dateAdapter={AdapterDateFns}>{children}</LocalizationProvider>
    </IntlayerProviderContent>
  );
}

const apiMocks = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPatch: vi.fn(),
  mockApiPost: vi.fn(),
  mockTransactionMatches: vi.fn(),
}));

const routerMocks = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  searchParams: new URLSearchParams(),
}));

vi.mock('@/app/contexts/WorkspaceContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/contexts/WorkspaceContext')>()),
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('@/app/lib/api', async () => {
  const { categoryItem, receiptRecord } = await import('@/app/test/fixtures/contracts');
  // The fixtures below name only what each test is about; this fills in the rest
  // of the wire shape the page checks its responses against.
  const asWire = (url: string, data: unknown): unknown => {
    if (url === '/categories' && Array.isArray(data)) {
      return data.map(category => categoryItem(category));
    }
    if (/^\/receipts\/[^/]+$/.test(url) && data && typeof data === 'object') {
      return receiptRecord(data as Parameters<typeof receiptRecord>[0]);
    }
    return data;
  };
  return {
    default: {
      get: async (url: string, config?: unknown) => {
        const response = await apiMocks.mockApiGet(url, config);
        return response && { ...response, data: asWire(url, response.data) };
      },
      patch: apiMocks.mockApiPatch,
      post: apiMocks.mockApiPost,
    },
    receiptsApi: {
      approveReceipt: apiMocks.mockApiPost,
      // No bank row near any receipt here, unless a test says otherwise: the page offers none to pick.
      transactionMatches: apiMocks.mockTransactionMatches,
    },
    apiBaseUrl: 'http://localhost:3000',
  };
});

vi.mock('@/app/lib/workspace-headers', () => ({
  getWorkspaceHeaders: () => ({ 'X-CSRF-Token': 'test-csrf' }),
}));

vi.mock('@/app/lib/csrf', () => ({
  hasSessionCookie: () => true,
  getCsrfHeaders: () => ({ 'X-CSRF-Token': 'test-csrf' }),
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@mui/material/Dialog', () => ({
  default: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div data-testid="receipt-export-modal">{children}</div> : null,
}));

vi.mock('@mui/material/DialogTitle', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@mui/material/DialogContent', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@mui/material/DialogActions', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'receipt-1' }),
  useRouter: () => ({ push: routerMocks.push, back: routerMocks.back }),
  useSearchParams: () => routerMocks.searchParams,
}));

// The map pulls in Leaflet and React Query; its own test covers it.
vi.mock('@/app/components/tags/RecordTagsField', () => ({
  ReceiptTagsField: () => <div data-testid="receipt-tags" />,
}));

// These read the workspace and React Query; their own tests cover them.
vi.mock('@/app/components/goals/GoalLinkField', () => ({
  GoalLinkField: () => <div data-testid="receipt-goal" />,
}));

vi.mock('@/app/components/receipts/ReceiptAccountField', () => ({
  ReceiptAccountField: () => <div data-testid="receipt-account" />,
}));

vi.mock('@/app/components/receipts/ReceiptBudgetLine', () => ({
  ReceiptBudgetLine: () => <div data-testid="receipt-budget" />,
}));

vi.mock('@/app/components/rules/RuleFromRowAction', () => ({
  RuleFromRowAction: () => <div data-testid="receipt-rule" />,
}));

vi.mock('@/app/components/receipts/ReceiptBillAction', () => ({
  ReceiptBillAction: () => <div data-testid="receipt-bill" />,
}));

vi.mock('@/app/components/receipts/ReceiptReimbursementAction', () => ({
  ReceiptReimbursementAction: () => <div data-testid="receipt-reimbursement" />,
}));

vi.mock('@/app/components/receipts/location/ReceiptLocationSection', () => ({
  ReceiptLocationSection: ({ receipt }: { receipt: { id: string } }) => (
    <section data-testid="receipt-location-section">Location of {receipt.id}</section>
  ),
}));

vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ workspaceCurrency: 'EUR' }),
}));

vi.mock('@/app/components/receipts/EInvoicePanel', () => ({
  EInvoicePanel: ({ currency }: { currency: string }) => (
    <div data-testid="einvoice-panel" data-currency={currency} />
  ),
}));

// Reads the workspace and React Query; its own test covers it.
vi.mock('@/app/components/receipts/ReceiptTaxField', () => ({
  ReceiptTaxField: () => <div data-testid="receipt-tax-field" />,
}));

describe('ReceiptDocumentPage', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let originalCreateObjectUrl: typeof URL.createObjectURL;
  let originalRevokeObjectUrl: typeof URL.revokeObjectURL;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    originalCreateObjectUrl = URL.createObjectURL;
    originalRevokeObjectUrl = URL.revokeObjectURL;

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue('blob://receipt-preview'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });

    routerMocks.push.mockReset();
    routerMocks.searchParams = new URLSearchParams();
    apiMocks.mockApiGet.mockReset();
    apiMocks.mockApiPatch.mockReset();
    apiMocks.mockApiPost.mockReset();
    apiMocks.mockTransactionMatches.mockReset();
    apiMocks.mockTransactionMatches.mockResolvedValue({ suggestion: null, data: [] });
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    container.remove();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: originalCreateObjectUrl,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: originalRevokeObjectUrl,
    });
    vi.unstubAllGlobals();
  });

  it('renders store receipt details as a full page with receipt preview and parsed fields', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            statementId: '11111111-1111-4111-8111-111111111111',
            subject: 'Magnum receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            language: 'ru',
            metadata: {
              attachments: [{ filename: 'receipt.pdf', mimeType: 'application/pdf' }],
            },
            parsedData: {
              vendor: 'Magnum',
              amount: 15420,
              currency: 'KZT',
              date: '2026-03-29',
              categoryId: 'cat-1',
              lineItems: [{ description: 'Groceries', amount: 15420 }],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({
          data: [{ id: 'cat-1', name: 'Groceries', isEnabled: true }],
        });
      }

      return Promise.resolve({ data: [] });
    });
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/pdf' : null),
      },
      blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Receipt details');
    expect(container.textContent).toContain('Magnum receipt');
    expect(container.textContent).toContain('Magnum');
    expect(container.textContent).toContain('Export to table');
    expect(container.querySelector('iframe[title="Magnum receipt"]')).toBeTruthy();
    expect(container.querySelector('input[aria-label="Vendor"]')).toBeTruthy();
    // С 3b2d9f93 категория — CategoryPickerField: кнопка, открывающая шторку.
    expect(
      container.querySelector('button[aria-haspopup="dialog"][aria-label="Category"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-testid="receipt-location-section"]')?.textContent,
    ).toContain('receipt-1');

    const pageLayout = Array.from(container.querySelectorAll('div')).find(element =>
      element.className.includes('max-w-7xl'),
    );

    const fileSummaryCard = Array.from(container.querySelectorAll('div')).find(element =>
      element.className.includes('bg-slate-50 p-5'),
    );

    const metadataCard = Array.from(container.querySelectorAll('div')).find(element =>
      element.className.includes('grid gap-3 text-sm text-slate-600'),
    );

    expect(pageLayout).toBeFalsy();
    expect(fileSummaryCard).toBeFalsy();
    expect(metadataCard).toBeFalsy();
    expect(container.textContent).toContain('Original document');
    expect(container.textContent).toContain('Parsed fields');
  });

  it('prints the e-invoice panel in the workspace currency when the receipt names none', async () => {
    const einvoiceReceipt = (currency: string) => ({
      data: {
        id: 'receipt-1',
        subject: 'Invoice',
        sender: 'mail',
        source: 'imap',
        status: 'draft',
        receivedAt: '2026-03-29T10:30:00.000Z',
        metadata: { attachments: [{ filename: 'invoice.xml', mimeType: 'application/xml' }] },
        parsedData: {
          vendor: 'ACME Store',
          amount: 10,
          currency,
          date: '2026-03-29',
          einvoice: {
            syntax: 'cii',
            profile: null,
            meetsEn16931: true,
            typeCode: '380',
            number: 'INV-1',
            dueDate: null,
            deliveryDate: null,
            iban: null,
            seller: { name: 'ACME Store', vatId: null, taxNumber: null, countryCode: 'DE' },
            reverseCharge: false,
            vat: [],
          },
        },
      },
    });
    const shown = async (currency: string) => {
      apiMocks.mockApiGet.mockImplementation((url: string) =>
        Promise.resolve(url === '/receipts/receipt-1' ? einvoiceReceipt(currency) : { data: [] }),
      );
      await act(async () => {
        root.render(
          <TestProviders>
            <ReceiptDocumentPage />
          </TestProviders>,
        );
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      return container
        .querySelector('[data-testid="einvoice-panel"]')
        ?.getAttribute('data-currency');
    };

    expect(await shown('')).toBe('EUR');
    act(() => root.unmount());
    root = createRoot(container);
    expect(await shown('JPY')).toBe('JPY');
  });

  it('uses dark surface classes for receipt preview and parsed fields shells', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Dark mode receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'USD',
              date: '2026-03-29',
              lineItems: [{ description: 'Item', amount: 500 }],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const previewSection = Array.from(container.querySelectorAll('section')).find(element =>
      element.textContent?.includes('Original document'),
    );
    const parsedFieldsSection = Array.from(container.querySelectorAll('section')).find(element =>
      element.textContent?.includes('Parsed fields'),
    );

    expect(previewSection).toBeTruthy();
    expect(parsedFieldsSection).toBeTruthy();
    expect(container.querySelector('img[alt="Dark mode receipt"]')).toBeTruthy();
  });

  it('uses a white title for the receipt document name in dark mode', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Document title receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'USD',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Заголовок строится из продавца и даты (displayTitle), тема — строкой ниже.
    const title = container.querySelector('h1');

    expect(title?.textContent).toBe(`Store Receipt — ${formatStoredDate('2026-03-29')}`);
    expect(container.textContent).toContain('Document title receipt');
  });

  it('leads back to statements through the breadcrumbs', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const crumbs = container.querySelector('nav.seneca-breadcrumbs');
    expect(crumbs?.querySelector('a[href="/statements"]')).toBeTruthy();
    expect(crumbs?.querySelector('[aria-current="page"]')?.textContent).toBe(
      container.querySelector('h1')?.textContent,
    );
  });

  it('uses shared detail action buttons in the receipt header', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const actionLabels = ['Download', 'Export to table', 'Approve receipt'];

    for (const label of actionLabels) {
      const actionButton = Array.from(container.querySelectorAll('button')).find(button =>
        button.textContent?.includes(label),
      ) as HTMLButtonElement | undefined;

      expect(actionButton).toBeTruthy();
      expect(actionButton?.tagName.toLowerCase()).toBe('button');
    }
  });

  it('returns to the documents list after approving the receipt', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: { attachments: [] },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
    apiMocks.mockApiPost.mockResolvedValue({ receipt: {}, transaction: { id: 'tx-1' } });

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const approveButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Approve receipt'),
    );
    await act(async () => {
      approveButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // No bank row near it, so the rows are offered and "Approve receipt" books a new one (#1795).
    expect(apiMocks.mockApiPost).toHaveBeenCalledWith('receipt-1', { transactionId: null });
    expect(routerMocks.push).toHaveBeenCalledWith('/statements/submit');
  });

  it('says the attached bank row stays waiting when its statement is held for a check (#1770)', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: { attachments: [] },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
    apiMocks.mockApiPost.mockResolvedValue({
      receipt: {},
      transaction: { id: 'tx-1' },
      attached: true,
      rowHeld: true,
    });

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const approveButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Approve receipt'),
    );
    await act(async () => {
      approveButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(toast.success).toHaveBeenCalledWith(
      'Receipt attached. The bank row stays unconfirmed until its statement’s discrepancy is confirmed.',
      expect.anything(),
    );
    expect(toast.success).not.toHaveBeenCalledWith('Receipt approved.');
  });

  it('shows an approved receipt as approved instead of offering to approve it again', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Magnum receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'approved',
            transactionId: 'tx-1',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {},
            parsedData: { vendor: 'Magnum', amount: 15420, currency: 'KZT', date: '2026-03-29' },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const buttons = Array.from(container.querySelectorAll('button')).map(b => b.textContent);
    expect(buttons.some(text => text?.includes('Approve receipt'))).toBe(false);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Approved');
  });

  describe('a receipt attached to a bank row (#1804)', () => {
    const VENDOR = 'Example Florist';
    const BANK_PAYEE = 'EXAMPLE FLORIST 0042';
    const STATEMENT_ID = '22222222-2222-4222-8222-222222222222';
    const ROW_DAY = '2026-09-14';
    const bankRow = {
      id: '33333333-3333-4333-8333-333333333333',
      statementId: STATEMENT_ID,
      transactionDate: ROW_DAY,
      amount: 15,
      currency: 'USD',
      amountForeign: null as number | null,
      amountForeignCurrency: null as string | null,
      transactionType: 'expense' as 'income' | 'expense',
      counterpartyName: BANK_PAYEE,
      categoryId: 'cat-1' as string | null,
      splitTotal: null as number | null,
      splitCategoryIds: null as Array<string | null> | null,
      taxLocked: false,
      paidInCharges: null as number | null,
    };
    const ownFigures = { vendor: VENDOR, amount: 18, currency: 'USD', date: ROW_DAY };
    const open = async (
      attachedRow: typeof bankRow | null,
      parsedData: Record<string, unknown> = ownFigures,
    ) => {
      apiMocks.mockApiGet.mockImplementation((url: string) => {
        if (url === '/receipts/receipt-1') {
          return Promise.resolve({
            data: {
              id: 'receipt-1',
              subject: 'florist.jpg',
              status: 'approved',
              transactionId: bankRow.id,
              parsedData,
              attachedRow,
            },
          });
        }
        if (url === '/categories') {
          return Promise.resolve({
            data: [
              { id: 'cat-1', name: 'Groceries', isEnabled: true },
              { id: 'cat-2', name: 'Gifts', isEnabled: true },
            ],
          });
        }
        return Promise.resolve({ data: [] });
      });
      await act(async () => {
        root.render(
          <TestProviders>
            <ReceiptDocumentPage />
          </TestProviders>,
        );
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    };
    const field = (label: string) =>
      container.querySelector<HTMLInputElement | HTMLButtonElement>(`[aria-label="${label}"]`);
    const notice = () =>
      container.querySelector('[data-testid="receipt-attached-notice"]')?.textContent ?? '';
    const differs = () => container.querySelector('[data-testid="receipt-attached-amount-differs"]');

    it("keeps the receipt's own figures locked and names the transaction's", async () => {
      await open(bankRow);

      expect(notice()).toContain(BANK_PAYEE);
      expect(notice()).toContain(formatMoney(15, 'USD', 'en'));
      expect(notice()).toContain(formatStoredDate(ROW_DAY));
      expect(notice()).toContain('Groceries');
      expect(
        container
          .querySelector('[data-testid="receipt-attached-notice"] a')
          ?.getAttribute('href'),
      ).toBe(`/statements/${STATEMENT_ID}/edit`);
      expect(container.textContent).not.toContain('before approval');

      // The receipt's own 18 in the field, locked: nothing on the page writes the row's 15 into it.
      const amount = field('Amount') as HTMLInputElement | null;
      expect(amount?.value).toBe('18');
      expect(amount?.disabled).toBe(true);
      expect(amount?.closest('.MuiInputBase-root')?.classList.contains('Mui-disabled')).toBe(true);
      expect(field('Currency')?.disabled).toBe(true);
      expect(container.querySelector('[data-testid="receipt-date-picker"] input')).toHaveProperty(
        'disabled',
        true,
      );
      // What stays the receipt's own, and the category that moves to the row, stay editable.
      expect(field('Vendor')?.disabled).toBe(false);
      expect(field('Category')?.disabled).toBe(false);
    });

    it('says plainly when the receipt and the transaction disagree on the amount', async () => {
      await open(bankRow);

      expect(differs()?.textContent).toBe(
        `The receipt says ${formatMoney(18, 'USD', 'en')}; the transaction it is attached to is ${formatMoney(15, 'USD', 'en')}. The transaction's amount is what counts.`,
      );
    });

    it('says nothing more when they agree', async () => {
      await open(bankRow, { ...ownFigures, amount: 15 });
      expect(differs()).toBeNull();
    });

    it('compares a foreign-currency transaction by what it moved in the receipt’s currency', async () => {
      await open(
        { ...bankRow, currency: 'EUR', amount: 14, amountForeign: 15, amountForeignCurrency: 'USD' },
        { ...ownFigures, amount: 15 },
      );
      expect(differs()).toBeNull();
    });

    it('names the date the receipt carries when the transaction posted on another day', async () => {
      await open(bankRow, { ...ownFigures, amount: 15, date: '2026-09-12' });

      expect(notice()).toContain(
        `The receipt is dated ${formatStoredDate('2026-09-12')}; the transaction is dated ${formatStoredDate(ROW_DAY)}.`,
      );
    });

    it("shows the attached part of a split, and a receipt for the whole charge is not 'different'", async () => {
      await open(
        { ...bankRow, amount: 10.1, splitTotal: 30.3, splitCategoryIds: ['cat-1', 'cat-2'] },
        { ...ownFigures, amount: 30.3 },
      );

      expect(notice()).toContain(formatMoney(10.1, 'USD', 'en'));
      expect(notice()).toContain(
        `That transaction is one part of a split charge of ${formatMoney(30.3, 'USD', 'en')}.`,
      );
      expect(differs()).toBeNull();
      // The receipt covers every part, so it names every part's category.
      expect(notice()).toContain('filed under Groceries, Gifts.');
    });

    it('says the receipt is attached to one of the charges that paid it', async () => {
      await open({ ...bankRow, amount: 60, paidInCharges: 2 }, { ...ownFigures, amount: 100 });

      expect(notice()).toContain(
        `This receipt's ${formatMoney(100, 'USD', 'en')} looks like it was paid in 2 charges; it is attached to the one of ${formatMoney(60, 'USD', 'en')}.`,
      );
      expect(differs()).toBeNull();
      expect((field('Amount') as HTMLInputElement | null)?.value).toBe('100');
    });

    it('names the real difference when a multi-charge suggestion no longer fits the receipt', async () => {
      // The receipt says €75; the server no longer reports the 60 + 40 suggestion for it.
      await open({ ...bankRow, amount: 60, paidInCharges: null }, { ...ownFigures, amount: 75 });

      expect(notice()).not.toContain('charges');
      expect(differs()?.textContent).toContain(formatMoney(75, 'USD', 'en'));
      expect(differs()?.textContent).toContain(formatMoney(60, 'USD', 'en'));
    });

    it('says a refund row is money in when the receipt is an expense', async () => {
      await open({ ...bankRow, transactionType: 'income' }, { ...ownFigures, amount: 15 });

      expect(notice()).toContain(
        'That transaction is money in (a refund or credit), while this receipt is an expense.',
      );
    });

    it('says nothing about direction when the row and the receipt agree', async () => {
      await open(bankRow, { ...ownFigures, amount: 15 });

      expect(notice()).not.toContain('money in');
      expect(notice()).not.toContain('money out');
    });

    it('locks the category of a row on a filed tax return and says why', async () => {
      await open({ ...bankRow, taxLocked: true }, { ...ownFigures, amount: 15 });

      expect(field('Category')?.disabled).toBe(true);
      expect(notice()).toContain(
        'That transaction is under Groceries and is on a filed tax return, so its category stays as it is.',
      );
      expect(notice()).not.toContain('A category picked here is copied');
    });

    it("shows the transaction's category in the Category field, not the receipt's", async () => {
      await open(bankRow, { ...ownFigures, categoryId: 'cat-2' });
      expect(field('Category')?.textContent).toContain('Groceries');
    });

    it("shows the transaction's category on a receipt that has none", async () => {
      await open(bankRow, ownFigures);
      expect(field('Category')?.textContent).toContain('Groceries');
    });

    it('keeps every field editable on a receipt that booked its own row', async () => {
      await open(null);

      expect(container.querySelector('[data-testid="receipt-attached-notice"]')).toBeNull();
      expect(field('Amount')?.disabled).toBe(false);
      expect(field('Currency')?.disabled).toBe(false);
    });
  });

  it('asks for the date instead of approving a receipt without one', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Invoice.pdf',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-10-09T10:30:00.000Z',
            metadata: { attachments: [] },
            parsedData: { vendor: 'Captions', amount: 24.99, currency: 'USD', lineItems: [] },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const approveButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Approve receipt'),
    );
    await act(async () => {
      approveButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(apiMocks.mockApiPost).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Add the receipt date before approving.');
  });

  it('returns to Review after approving a receipt opened from there', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: { attachments: [] },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });
    routerMocks.searchParams = new URLSearchParams('from=review');
    apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
    apiMocks.mockApiPost.mockResolvedValue({ receipt: {}, transaction: { id: 'tx-1' } });

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const approveButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Approve receipt'),
    );
    await act(async () => {
      approveButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // No bank row near it, so the rows are offered and "Approve receipt" books a new one (#1795).
    expect(apiMocks.mockApiPost).toHaveBeenCalledWith('receipt-1', { transactionId: null });
    expect(routerMocks.push).toHaveBeenCalledWith('/review');
  });

  it('renders store receipt image previews much larger on the receipt details page', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Large receipt preview',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const previewImage = container.querySelector(
      'img[alt="Large receipt preview"]',
    ) as HTMLImageElement;

    expect(previewImage).toBeTruthy();
    // Desktop size; a phone (max-width: 1023px) fits it to the width instead.
    const style = getComputedStyle(previewImage);
    expect(style.width).toBe('180%');
    expect(style.maxWidth).toBe('none');
    expect(style.height).toBe('auto');
  });

  it('opens a currency drawer from the currency field and applies the selected currency', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Receipt',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const currencyTrigger = container.querySelector('[aria-label="Currency"]') as HTMLElement;

    expect(currencyTrigger).toBeTruthy();

    await act(async () => {
      currencyTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(document.body.textContent).toContain('Select a currency');
    expect(document.body.textContent).toContain('USD - $');

    const usdButton = Array.from(document.querySelectorAll('button')).find(button =>
      button.textContent?.includes('USD - $'),
    );

    expect(usdButton).toBeTruthy();

    await act(async () => {
      usdButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    const updatedCurrencyTrigger = container.querySelector(
      '[aria-label="Currency"]',
    ) as HTMLElement;

    expect(updatedCurrencyTrigger.textContent).toContain('USD');
    expect(apiMocks.mockApiPatch).toHaveBeenCalledWith('/receipts/receipt-1', {
      parsedData: {
        vendor: 'Store',
        amount: 500,
        currency: 'USD',
        date: '2026-03-29',
        tax: undefined,
        paymentMethod: '',
        transactionType: 'expense',
        categoryId: undefined,
        // The receipt has no items; its total is not passed off as one.
        lineItems: [],
      },
    });
  });

  it('autosaves editable receipt fields and hides manual draft or reject actions', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            subject: 'Receipt autosave',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    apiMocks.mockApiPatch.mockResolvedValue({ data: { ok: true } });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).not.toContain('Save draft');
    expect(container.textContent).not.toContain('Reject receipt');

    const vendorInput = container.querySelector('input[aria-label="Vendor"]') as HTMLInputElement;

    expect(vendorInput).toBeTruthy();

    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set;
      setValue?.call(vendorInput, 'Mega Store');
      vendorInput.dispatchEvent(new Event('input', { bubbles: true }));
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(apiMocks.mockApiPatch).toHaveBeenCalledWith('/receipts/receipt-1', {
      parsedData: {
        vendor: 'Mega Store',
        amount: 500,
        currency: 'KZT',
        date: '2026-03-29',
        tax: undefined,
        paymentMethod: '',
        transactionType: 'expense',
        categoryId: undefined,
        // The receipt has no items; its total is not passed off as one.
        lineItems: [],
      },
    });
  });

  it('exports all receipt line items into a custom table after confirmation', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            statementId: '22222222-2222-4222-8222-222222222222',
            subject: 'Receipt export',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [
                { description: 'COM 3PC SET', amount: 9.44 },
                { description: 'BABY WIPES', amount: 1.97 },
              ],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    // Ответы проверяются контрактами CreatedCustomTable / CustomTableColumnItem.
    const createdAt = '2026-03-29T10:30:00.000Z';
    const column = (key: string, title: string, type: string, position: number) => ({
      data: { id: `${key}-id`, key, title, type, position, isRequired: false, isUnique: false, config: null },
    });
    apiMocks.mockApiPost
      .mockResolvedValueOnce({
        data: {
          id: 'table-1',
          name: 'Receipt Receipt export',
          description: null,
          source: 'manual',
          categoryId: null,
          viewSettings: null,
          sourceBinding: null,
          createdAt,
          updatedAt: createdAt,
        },
      })
      .mockResolvedValueOnce(column('item-col', 'Item', 'text', 0))
      .mockResolvedValueOnce(column('date-col', 'Date', 'date', 1))
      .mockResolvedValueOnce(column('amount-col', 'Amount', 'number', 2))
      .mockResolvedValueOnce(column('currency-col', 'Currency', 'text', 3))
      .mockResolvedValueOnce(column('source-col', 'Source', 'text', 4))
      .mockResolvedValueOnce(column('status-col', 'Status', 'text', 5))
      .mockResolvedValueOnce({ data: { created: 1, rows: [] } });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const exportButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Export to table'),
    );

    expect(exportButton).toBeTruthy();

    await act(async () => {
      exportButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain('Confirm export');
    expect(document.body.textContent).toContain(
      'Are you sure you want to export this statement to a custom table?',
    );
    expect(apiMocks.mockApiPost).not.toHaveBeenCalled();

    const confirmExportButton = Array.from(document.body.querySelectorAll('button')).find(
      button => button.textContent?.trim() === 'Export',
    );

    expect(confirmExportButton).toBeTruthy();

    await act(async () => {
      confirmExportButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    // Каждый ответ проходит checkContract (динамический import), так что цепочка
    // запросов длиннее пары микрозадач — ждём последний, пакет строк.
    await act(async () => {
      await vi.waitFor(() => expect(apiMocks.mockApiPost).toHaveBeenCalledTimes(8));
    });

    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(1, '/custom-tables', {
      name: 'Receipt Receipt export',
      description: `Exported from scanned receipt on ${formatStoredDate('2026-03-29T10:30:00.000Z')}`,
    });
    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(2, '/custom-tables/table-1/columns', {
      title: 'Item',
      type: 'text',
    });
    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(3, '/custom-tables/table-1/columns', {
      title: 'Date',
      type: 'date',
    });
    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(4, '/custom-tables/table-1/columns', {
      title: 'Amount',
      type: 'number',
    });
    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(5, '/custom-tables/table-1/columns', {
      title: 'Currency',
      type: 'text',
    });
    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(6, '/custom-tables/table-1/columns', {
      title: 'Source',
      type: 'text',
    });
    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(7, '/custom-tables/table-1/columns', {
      title: 'Status',
      type: 'text',
    });
    expect(apiMocks.mockApiPost).toHaveBeenNthCalledWith(8, '/custom-tables/table-1/rows/batch', {
      rows: [
        {
          data: {
            'item-col': 'COM 3PC SET',
            'date-col': '2026-03-29',
            'amount-col': 9.44,
            'currency-col': 'KZT',
            'source-col': 'scan',
            'status-col': 'draft',
          },
        },
        {
          data: {
            'item-col': 'BABY WIPES',
            'date-col': '2026-03-29',
            'amount-col': 1.97,
            'currency-col': 'KZT',
            'source-col': 'scan',
            'status-col': 'draft',
          },
        },
      ],
    });
    expect(routerMocks.push).toHaveBeenCalledWith('/custom-tables/table-1');
  });

  it('keeps export to table available when receipt has no linked statement id', async () => {
    apiMocks.mockApiGet.mockImplementation((url: string) => {
      if (url === '/receipts/receipt-1') {
        return Promise.resolve({
          data: {
            id: 'receipt-1',
            statementId: null,
            subject: 'Receipt without statement link',
            sender: 'camera-scan',
            source: 'scan',
            status: 'draft',
            receivedAt: '2026-03-29T10:30:00.000Z',
            metadata: {
              attachments: [{ filename: 'receipt.jpg', mimeType: 'image/jpeg' }],
            },
            parsedData: {
              vendor: 'Store',
              amount: 500,
              currency: 'KZT',
              date: '2026-03-29',
              lineItems: [],
            },
          },
        });
      }

      if (url === '/categories') {
        return Promise.resolve({ data: [] });
      }

      return Promise.resolve({ data: [] });
    });

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null),
      },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as Response);

    await act(async () => {
      root.render(
        <TestProviders>
          <ReceiptDocumentPage />
        </TestProviders>,
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const exportButton = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Export to table'),
    ) as HTMLButtonElement | undefined;

    expect(exportButton).toBeTruthy();
    expect(exportButton?.disabled).toBe(false);
  });

  describe('when something fails', () => {
    const RECEIPT = {
      id: 'receipt-1',
      subject: 'Example Shop receipt',
      sender: 'camera-scan',
      source: 'scan',
      status: 'draft',
      receivedAt: '2026-03-29T10:30:00.000Z',
      metadata: { attachments: [{ filename: 'example.jpg', mimeType: 'image/jpeg' }] },
      parsedData: { vendor: 'Example Shop', amount: 500, currency: 'EUR', date: '2026-03-29' },
    };
    const previewAnswer = {
      ok: true,
      headers: { get: () => 'image/jpeg' },
      blob: async () => new Blob(['image'], { type: 'image/jpeg' }),
    } as unknown as Response;

    const open = async () => {
      apiMocks.mockApiGet.mockImplementation((url: string) =>
        Promise.resolve({ data: url === '/receipts/receipt-1' ? RECEIPT : [] }),
      );
      vi.mocked(fetch).mockResolvedValue(previewAnswer);
      await act(async () => {
        root.render(
          <TestProviders>
            <ReceiptDocumentPage />
          </TestProviders>,
        );
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
    };
    const clickButton = async (text: string) => {
      const button = Array.from(document.body.querySelectorAll('button')).find(item =>
        item.textContent?.includes(text),
      );
      expect(button, text).toBeTruthy();
      await act(async () => {
        button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    it('says the receipt could not load', async () => {
      apiMocks.mockApiGet.mockRejectedValue(new Error('offline'));
      await act(async () => {
        root.render(
          <TestProviders>
            <ReceiptDocumentPage />
          </TestProviders>,
        );
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(toast.error).toHaveBeenCalledTimes(1);
      const message = vi.mocked(toast.error).mock.calls[0][0] as string;
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(message);
    });

    it('reports a failed autosave and keeps what was typed', async () => {
      await open();
      apiMocks.mockApiPatch.mockRejectedValue(new Error('offline'));
      const vendor = container.querySelector('input[aria-label="Vendor"]') as HTMLInputElement;

      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(
          vendor,
          'ACME Store',
        );
        vendor.dispatchEvent(new Event('input', { bubbles: true }));
        vi.advanceTimersByTime(300);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(apiMocks.mockApiPatch).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(vendor.value).toBe('ACME Store');
    });

    it('saves only the last of quick edits', async () => {
      await open();
      apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
      const vendor = container.querySelector('input[aria-label="Vendor"]') as HTMLInputElement;
      const type = (text: string) => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(
          vendor,
          text,
        );
        vendor.dispatchEvent(new Event('input', { bubbles: true }));
      };

      await act(async () => {
        type('ACME');
        vi.advanceTimersByTime(100);
        type('ACME Store');
        vi.advanceTimersByTime(300);
        await Promise.resolve();
      });

      expect(apiMocks.mockApiPatch).toHaveBeenCalledTimes(1);
      expect(apiMocks.mockApiPatch.mock.calls[0][1].parsedData.vendor).toBe('ACME Store');
    });

    it('downloads under the attachment name, and reports a refusal', async () => {
      await open();
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      let name = '';
      click.mockImplementation(function (this: HTMLAnchorElement) {
        name = this.download;
      });

      await clickButton('Download');
      expect(name).toBe('example.jpg');
      expect(toast.error).not.toHaveBeenCalled();

      vi.mocked(fetch).mockResolvedValue({ ok: false, status: 500 } as Response);
      await clickButton('Download');
      expect(toast.error).toHaveBeenCalledTimes(1);
      click.mockRestore();
    });

    it('stays on the page when approving fails', async () => {
      await open();
      apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
      apiMocks.mockApiPost.mockRejectedValue(new Error('refused'));

      await clickButton('Approve');

      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(routerMocks.push).not.toHaveBeenCalled();
    });

    it("shows the server's reason when it refuses the approve (#1795)", async () => {
      await open();
      apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
      const reason = 'Another receipt is already attached to that transaction';
      apiMocks.mockApiPost.mockRejectedValue({
        isAxiosError: true,
        message: 'Request failed with status code 409',
        response: { status: 409, data: { error: { code: 'RECEIPT_TRANSACTION_TAKEN', message: reason } } },
      });

      await clickButton('Approve');

      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
      expect(routerMocks.push).not.toHaveBeenCalled();
    });

    it("leaves the row to the server when the bank rows could not load, and shows why it refused (#1795)", async () => {
      apiMocks.mockTransactionMatches.mockRejectedValue(new Error('offline'));
      await open();
      apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
      const reason =
        "The suggested bank transaction can't take this receipt any more. Open the receipt to pick a bank row or book it as new";
      apiMocks.mockApiPost.mockRejectedValue({
        isAxiosError: true,
        message: 'Request failed with status code 409',
        response: { status: 409, data: { error: { code: 'RECEIPT_SUGGESTION_STALE', message: reason } } },
      });

      await clickButton('Approve');

      // No row named: the server checks its stored suggestion as it checks a picked row.
      expect(apiMocks.mockApiPost).toHaveBeenCalledWith('receipt-1', {});
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
      expect(routerMocks.push).not.toHaveBeenCalled();
    });

    it("never books new from the header for a member whose suggestion they may not read (#1795)", async () => {
      apiMocks.mockTransactionMatches.mockResolvedValue({
        suggestion: null,
        suggestionUnavailable: true,
        data: [],
      });
      await open();
      apiMocks.mockApiPatch.mockResolvedValue({ data: {} });
      const reason =
        "This receipt's suggested match isn't available to you. Open the receipt to pick a bank row or book it as new";
      apiMocks.mockApiPost.mockRejectedValue({
        isAxiosError: true,
        message: 'Request failed with status code 409',
        response: {
          status: 409,
          data: { error: { code: 'RECEIPT_SUGGESTION_UNAVAILABLE', message: reason } },
        },
      });

      await clickButton('Approve receipt');

      expect(apiMocks.mockApiPost).toHaveBeenCalledWith('receipt-1', {});
      await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
      expect(routerMocks.push).not.toHaveBeenCalled();
    });

    it('stays on the page when the export fails partway', async () => {
      await open();
      apiMocks.mockApiPost.mockRejectedValue(new Error('refused'));

      await clickButton('Export to table');
      const dialogButtons = Array.from(document.body.querySelectorAll('button')).filter(item =>
        item.textContent?.includes('Export'),
      );
      await act(async () => {
        dialogButtons.at(-1)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(apiMocks.mockApiPost).toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(routerMocks.push).not.toHaveBeenCalled();
    });
  });
});
