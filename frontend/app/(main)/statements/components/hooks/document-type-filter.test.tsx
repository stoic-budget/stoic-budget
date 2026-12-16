// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyStatementsFilters,
  DEFAULT_STATEMENT_FILTERS,
  type StatementFilters,
} from '../filters/statement-filters';
import { mapReceiptsToStatements } from '../receipt-document-mapping';
import { buildDocumentStatements } from './statements-view-documents';
import { useReceiptDocumentsQuery } from './useReceiptDocumentsQuery';
import { useStatementsQuery } from './useStatementsQuery';

const api = vi.hoisted(() => ({ get: vi.fn(), listReceipts: vi.fn() }));
vi.mock('@/app/lib/api', () => ({
  default: { get: api.get },
  receiptDocumentsApi: { listReceipts: api.listReceipts },
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));

const statement = (id: string, fileType: string, fileName: string) => ({
  id,
  fileType,
  fileName,
  status: 'completed',
  stage: 'submit',
  bankName: 'other',
  currency: 'EUR',
  totalTransactions: 1,
  totalDebit: '12.00',
  totalCredit: '0.00',
  balanceStart: null,
  balanceEnd: null,
  statementDateFrom: '2026-12-01',
  statementDateTo: '2026-12-10',
  createdAt: '2026-12-11T09:00:00.000Z',
  updatedAt: '2026-12-11T09:00:00.000Z',
  processedAt: null,
  errorMessage: null,
  categoryId: null,
  category: null,
  tags: [],
  user: null,
  parsingDetails: null,
  transactionSummary: {
    description: null,
    exchangeRate: null,
    exchangeRateMixed: false,
    cardLabel: null,
    uncategorizedCount: 0,
  },
});

// Names that would mislead anything reading the name instead of the stored type.
const statements = [
  statement('st-pdf', 'pdf', 'Example Bank December'),
  statement('st-xlsx', 'xlsx', 'converted-from-pdf.xlsx'),
  statement('st-csv', 'csv', 'pdf-export.csv'),
  statement('st-image', 'image', 'page.pdf.png'),
  statement('st-ofx', 'ofx', 'december.ofx'),
  {
    ...statement('scan-statement', 'image', 'acme.png'),
    parsingDetails: { detectedBy: 'receipt-scan' },
  },
];

const receipt = (id: string, mimeTypes: string[], date = '2026-12-05') => ({
  id,
  subject: 'ACME Store.pdf',
  sender: 'manual-upload',
  receivedAt: '2026-12-11T09:00:00.000Z',
  status: 'draft',
  metadata: { attachments: mimeTypes.map(mimeType => ({ mimeType })) },
  parsedData: { amount: 12, currency: 'EUR', vendor: 'ACME Store', date },
});

const receipts = [
  receipt('rc-photo', ['image/jpeg']),
  receipt('rc-old-photo', ['image/png'], '2026-03-05'),
  receipt('rc-pdf', ['application/pdf', 'image/png']),
  receipt('rc-xml', ['application/xml']),
  receipt('rc-no-file', []),
];

/** The ids the list shows: the API's rows, through both queries and the filters. */
async function listed(changed: Partial<StatementFilters>): Promise<string[]> {
  const filters = { ...DEFAULT_STATEMENT_FILTERS, ...changed };
  const { result } = renderHook(
    () => ({
      statements: useStatementsQuery({ appliedFilters: filters, search: '', enabled: true }).data,
      receipts: useReceiptDocumentsQuery({ enabled: true }).data,
    }),
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => expect(result.current.statements && result.current.receipts).toBeTruthy());
  const documents = buildDocumentStatements({
    statements: result.current.statements ?? [],
    receiptStatements: mapReceiptsToStatements(result.current.receipts ?? [], 'EUR'),
    search: '',
  });
  return applyStatementsFilters(documents, filters, new Date(2026, 11, 16))
    .map(document => document.id)
    .sort();
}

describe('the Type filter on the documents list', () => {
  beforeEach(() => {
    // As the server does: `type` picks by the stored type.
    api.get.mockImplementation(
      async (_url: string, { params }: { params?: { type?: string } } = {}) => {
        const rows = statements.filter(row => !params?.type || row.fileType === params.type);
        return { data: { data: rows, total: rows.length, page: 1, limit: rows.length } };
      },
    );
    api.listReceipts.mockResolvedValue({ data: { receipts, total: receipts.length } });
  });

  it.each([
    ['pdf', ['rc-pdf', 'st-pdf']],
    ['xlsx', ['st-xlsx']],
    ['csv', ['st-csv']],
    ['image', ['rc-old-photo', 'rc-photo', 'st-image']],
    ['receipt', ['rc-no-file', 'rc-old-photo', 'rc-pdf', 'rc-photo', 'rc-xml']],
  ])('%s finds the documents whose stored file is one', async (type, ids) => {
    expect(await listed({ type })).toEqual(ids);
  });

  it('works together with the date filter', async () => {
    expect(await listed({ type: 'image', date: { preset: 'thisMonth' } })).toEqual([
      'rc-photo',
      'st-image',
    ]);
  });
});
