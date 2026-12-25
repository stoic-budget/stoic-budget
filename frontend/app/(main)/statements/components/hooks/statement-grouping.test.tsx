// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookWithQuery } from '@/app/test/query-wrapper';
import {
  DEFAULT_STATEMENT_FILTERS,
  STATEMENT_FILTERS_STORAGE_KEY,
  type StatementFilters,
} from '../filters/statement-filters';
import { useStatementsView } from './useStatementsView';

const api = vi.hoisted(() => ({ get: vi.fn(), listReceipts: vi.fn() }));
vi.mock('@/app/lib/api', () => ({
  default: { get: api.get },
  receiptDocumentsApi: { listReceipts: api.listReceipts },
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
const auth = vi.hoisted(() => ({ user: { id: 'user-1' } }));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => auth }));
const workspace = vi.hoisted(() => ({ currentWorkspace: { id: 'ws-1', currency: 'EUR' } }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({ useWorkspace: () => workspace }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/statements/submit',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));

const member = (id: string, name: string, email: string) => ({ id, name, email, avatarUrl: null });
const MEMBER_ONE = member('user-1', 'Member One', 'member-1@example.com');
const MEMBER_TWO = member('user-2', 'Member Two', 'member-2@example.com');

/** A statement for November that came in on a day of December. */
const statement = (id: string, addedOn: number, changed: Record<string, unknown> = {}) => ({
  id,
  fileType: 'pdf',
  fileName: `${id}.pdf`,
  status: 'completed',
  stage: 'submit',
  bankName: 'wise',
  currency: 'EUR',
  totalTransactions: 1,
  totalDebit: '10.00',
  totalCredit: '0.00',
  balanceStart: null,
  balanceEnd: null,
  statementDateFrom: '2026-11-01',
  statementDateTo: '2026-11-30',
  createdAt: `2026-12-${String(addedOn).padStart(2, '0')}T12:00:00.000Z`,
  updatedAt: '2026-12-11T12:00:00.000Z',
  processedAt: null,
  errorMessage: null,
  categoryId: null,
  category: null,
  tags: [],
  user: MEMBER_ONE,
  parsingDetails: null,
  transactionSummary: {
    description: null,
    exchangeRate: null,
    exchangeRateMixed: false,
    cardLabel: null,
    uncategorizedCount: 0,
  },
  ...changed,
});

const receipt = (id: string, receivedOn: number, changed: Record<string, unknown> = {}) => ({
  id,
  subject: `${id}.jpg`,
  sender: 'manual-upload',
  receivedAt: `2026-12-${String(receivedOn).padStart(2, '0')}T12:00:00.000Z`,
  status: 'approved',
  metadata: { attachments: [{ mimeType: 'image/jpeg' }] },
  parsedData: { amount: 10, currency: 'EUR', vendor: `ACME ${id}`, date: '2026-12-01' },
  ...changed,
});

const serve = (statements: unknown[], receipts: unknown[]) => {
  api.get.mockImplementation(async (url: string) =>
    url === '/statements'
      ? {
          data: { data: statements, total: statements.length, page: 1, limit: statements.length },
        }
      : { data: [] },
  );
  api.listReceipts.mockResolvedValue({ data: { receipts, total: receipts.length } });
};

const router = { push: vi.fn(), replace: vi.fn() } as unknown as AppRouterInstance;
const searchParams = new URLSearchParams() as never;
const listScrollRef = { current: null };

/** The page's own hook over the API's rows, with the filters saved in the browser. */
async function openList(filters: Partial<StatementFilters>) {
  localStorage.setItem(
    STATEMENT_FILTERS_STORAGE_KEY,
    JSON.stringify({ ...DEFAULT_STATEMENT_FILTERS, ...filters }),
  );
  const { result } = renderHookWithQuery(() =>
    useStatementsView({ router, searchParams, listScrollRef }),
  );
  await waitFor(() => expect(result.current.isPending).toBe(false));
  await waitFor(() =>
    expect(result.current.filterState.appliedFilters.groupBy).toBe(filters.groupBy ?? null),
  );
  return {
    result,
    ids: () => result.current.paginatedDisplayStatements.map(row => row.id),
    sort: (direction: 'asc' | 'desc') =>
      act(() => result.current.setDateSortDirection(direction)),
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('Group by on the documents list', () => {
  it.each<[string, unknown[], unknown[], string[], string[]]>([
    [
      // By the day a row prints: a receipt's is the one on the paper, not when it came in.
      'date',
      [
        statement('st-nov-late', 14),
        statement('st-oct', 13, { statementDateTo: '2026-10-31' }),
        statement('st-nov-early', 2),
      ],
      [
        receipt('rc-old', 3),
        receipt('rc-new', 9, {
          parsedData: { amount: 10, currency: 'EUR', vendor: 'ACME New', date: '2026-01-05' },
        }),
      ],
      ['rc-old', 'st-nov-late', 'st-nov-early', 'st-oct', 'rc-new'],
      ['rc-new', 'st-oct', 'st-nov-early', 'st-nov-late', 'rc-old'],
    ],
    [
      // By what a row says: parsed and validated are "Completed" too, a failed receipt is
      // "Error", and a draft receipt is "To review".
      'status',
      [
        statement('st-error', 14, { status: 'error', errorMessage: 'Could not read the file' }),
        statement('st-validated', 13, { status: 'validated' }),
        statement('st-review', 12, { status: 'needs_review' }),
        statement('st-completed', 11),
        statement('st-reading', 4, { status: 'uploaded' }),
      ],
      [
        receipt('rc-failed', 10, { status: 'failed' }),
        receipt('rc-review', 9, { status: 'needs_review' }),
        receipt('rc-parsed', 8, { status: 'parsed' }),
        receipt('rc-draft', 13, { status: 'draft' }),
        receipt('rc-reading', 7, { status: 'new' }),
      ],
      // Inside a group by the date each row prints: receipts December 1, statements November 30.
      [
        'rc-parsed',
        'st-validated',
        'st-completed',
        'rc-failed',
        'st-error',
        'rc-draft',
        'rc-review',
        'st-review',
        'rc-reading',
        'st-reading',
      ],
      [
        'st-completed',
        'st-validated',
        'rc-parsed',
        'st-error',
        'rc-failed',
        'st-review',
        'rc-review',
        'rc-draft',
        'st-reading',
        'rc-reading',
      ],
    ],
    [
      // A photographed receipt is a Receipt in the list, not an image.
      'type',
      [
        statement('st-pdf-new', 14),
        statement('st-image', 13, { fileType: 'image' }),
        statement('st-csv', 12, { fileType: 'csv' }),
        statement('st-pdf-old', 3),
      ],
      [receipt('rc-new', 11), receipt('rc-old', 2)],
      ['st-csv', 'st-image', 'st-pdf-new', 'st-pdf-old', 'rc-new', 'rc-old'],
      ['st-csv', 'st-image', 'st-pdf-old', 'st-pdf-new', 'rc-old', 'rc-new'],
    ],
    [
      // Two stored codes, one bank: both read "Bereke Bank".
      'bank',
      [
        statement('st-bereke-old-code', 14, { bankName: 'bereke_old' }),
        statement('st-wise-new', 13),
        statement('st-bereke-new-code', 12, { bankName: 'bereke_new' }),
        statement('st-bereke-old-code-2', 11, { bankName: 'bereke_old' }),
        statement('st-wise-old', 3),
      ],
      [receipt('rc-new', 10), receipt('rc-old', 2)],
      [
        'st-bereke-old-code',
        'st-bereke-new-code',
        'st-bereke-old-code-2',
        'rc-new',
        'rc-old',
        'st-wise-new',
        'st-wise-old',
      ],
      [
        'st-bereke-old-code-2',
        'st-bereke-new-code',
        'st-bereke-old-code',
        'rc-old',
        'rc-new',
        'st-wise-old',
        'st-wise-new',
      ],
    ],
    [
      // Receipts carry no member, so they stand together first.
      'user',
      [
        statement('st-two-new', 14, { user: MEMBER_TWO }),
        statement('st-one-new', 13),
        statement('st-two-old', 4, { user: MEMBER_TWO }),
        statement('st-one-old', 3),
      ],
      [receipt('rc-new', 11), receipt('rc-old', 2)],
      ['rc-new', 'rc-old', 'st-one-new', 'st-one-old', 'st-two-new', 'st-two-old'],
      ['rc-old', 'rc-new', 'st-one-old', 'st-one-new', 'st-two-old', 'st-two-new'],
    ],
    [
      // Documents in several currencies have no total and go last, by date too.
      'amount',
      [
        statement('st-mixed-old', 2, { totalDebit: null, totalCredit: null }),
        statement('st-90', 14, { totalDebit: '90.00' }),
        statement('st-10', 13),
        statement('st-mixed-new', 12, { totalDebit: null, totalCredit: null }),
      ],
      [
        receipt('rc-10', 11),
        receipt('rc-9', 10, { parsedData: { amount: 9, currency: 'EUR', vendor: 'ACME Nine' } }),
      ],
      ['rc-9', 'rc-10', 'st-10', 'st-90', 'st-mixed-new', 'st-mixed-old'],
      ['rc-9', 'st-10', 'rc-10', 'st-90', 'st-mixed-old', 'st-mixed-new'],
    ],
  ])('%s keeps equal rows together, by date inside a group', async (groupBy, statements, receipts, newestFirst, oldestFirst) => {
    serve(statements, receipts);
    const list = await openList({ groupBy });
    expect(list.ids()).toEqual(newestFirst);
    list.sort('asc');
    expect(list.ids()).toEqual(oldestFirst);
  });

  it('keeps the statements of one bank no parser knows together', async () => {
    const other = (id: string, addedOn: number, institution: string) =>
      statement(id, addedOn, {
        bankName: 'other',
        parsingDetails: { metadataExtracted: { institution } },
      });
    const typedIn = (id: string, addedOn: number, merchant: string) =>
      statement(id, addedOn, {
        bankName: 'other',
        parsingDetails: { importPreview: { source: 'manual-expense', merchant } },
      });
    serve(
      [
        other('st-alpha-new', 14, 'Alpha Example'),
        other('st-zeta', 13, 'Zeta Example'),
        other('st-alpha-old', 12, 'Alpha Example'),
        statement('st-wise', 11),
        typedIn('typed-shop-b', 10, 'ACME Store'),
        typedIn('typed-shop-a', 9, 'ACME Kiosk'),
        typedIn('typed-shop-b-old', 8, 'ACME Store'),
      ],
      [],
    );
    const list = await openList({ groupBy: 'bank' });
    expect(list.ids()).toEqual([
      'st-alpha-new',
      'st-alpha-old',
      'typed-shop-b',
      'typed-shop-a',
      'typed-shop-b-old',
      'st-zeta',
      'st-wise',
    ]);
  });

  it('groups by the amount the column shows', async () => {
    // Net: 0.30 - 0.10 and 0.20 - 0 both print 0.20. Their spending would order them otherwise.
    const net = (id: string, addedOn: number, totalCredit: string, totalDebit: string) =>
      statement(id, addedOn, { totalCredit, totalDebit });
    serve(
      [
        net('st-20-new', 14, '0.2000', '0.0000'),
        net('st-5', 13, '5.0000', '0.0000'),
        net('st-20-mid', 12, '0.3000', '0.1000'),
        net('st-loss', 11, '1.0000', '9.0000'),
        net('st-20-old', 10, '0.2000', '0.0000'),
      ],
      [],
    );
    const list = await openList({ groupBy: 'amount', amountView: 'net' });
    expect(list.ids()).toEqual(['st-loss', 'st-20-new', 'st-20-mid', 'st-20-old', 'st-5']);
  });

  it('goes only by date without Group by', async () => {
    serve(
      [statement('st-csv', 14, { fileType: 'csv' }), statement('st-pdf', 12)],
      [receipt('rc-new', 13), receipt('rc-old', 2)],
    );
    const list = await openList({});
    // By the date each row prints: the receipts December 1, the statements November 30;
    // on one day the later upload is the newer.
    expect(list.ids()).toEqual(['rc-new', 'rc-old', 'st-csv', 'st-pdf']);
    list.sort('asc');
    expect(list.ids()).toEqual(['st-pdf', 'st-csv', 'rc-old', 'rc-new']);
  });

  it('groups the whole list, not one page of it', async () => {
    // CSV and PDF take turns by date, so a page grouped on its own would hold both.
    const statements = Array.from({ length: 40 }, (_, index) =>
      statement(`st-${index}`, 1 + (index % 28), { fileType: index % 2 ? 'pdf' : 'csv' }),
    );
    serve(statements, [receipt('rc-1', 28)]);
    const { result } = await openList({ groupBy: 'type' });
    const types = () => result.current.paginatedDisplayStatements.map(row => row.fileType);
    expect(types()).toEqual([...Array(20).fill('csv'), ...Array(10).fill('pdf')]);
    act(() => result.current.setPage(2));
    expect(types()).toEqual([...Array(10).fill('pdf'), 'receipt']);
  });

  it('marks possible duplicates the same, grouped or not', async () => {
    const duplicates = [
      statement('st-first', 4, { status: 'needs_review' }),
      statement('st-other', 5, { totalDebit: '55.00' }),
      statement('st-second', 6),
    ];
    serve(duplicates, []);
    const marks = async (groupBy: string | null) => {
      const { result } = await openList({ groupBy });
      return [...result.current.duplicateMetaById].map(([id, meta]) => [id, meta.role]).sort();
    };
    const expected = [
      ['st-first', 'primary'],
      ['st-second', 'suspected'],
    ];
    expect(await marks(null)).toEqual(expected);
    expect(await marks('status')).toEqual(expected);
  });
});
