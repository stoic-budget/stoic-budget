import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { readStatementRows } from './statement-edit-async';
import { bulkDeleteAction } from './statement-edit-sync';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: { get: mocks.get, post: mocks.post } }));
vi.mock('react-hot-toast', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateDocumentLists: vi.fn() }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: async (_name: string, payload: unknown) => payload,
}));

const rows = Array.from({ length: 1001 }, (_, index) => ({ id: `tx-${index}` }));

/** The list endpoint: a page of `limit` rows and the total. */
const answerPage = async (url: string) => {
  const params = new URL(url, 'http://stand.test').searchParams;
  const limit = Number(params.get('limit'));
  const page = Number(params.get('page') ?? 1);
  const data = rows.slice((page - 1) * limit, page * limit);
  return apiResponse({ data, items: data, total: rows.length, page, limit });
};

describe('a statement with more than 1,000 rows', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is read to the last row', async () => {
    mocks.get.mockImplementation(answerPage);

    const read = await readStatementRows('st-1');

    expect(read).toHaveLength(1001);
    expect(read.at(-1)?.id).toBe('tx-1000');
  });

  it('is deleted in requests the server accepts (at most 1,000 ids each)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mocks.post.mockResolvedValue(apiResponse({}));
    mocks.get.mockImplementation(answerPage);
    const noop = vi.fn();

    await bulkDeleteAction('Delete?', vi.fn(), {
      statementId: 'st-1',
      setStatement: noop,
      selectedRows: new Set(rows.map(row => row.id)),
      setTransactions: noop,
      setSaving: noop,
      setSelectedRows: noop,
      setSuccess: noop,
      setError: noop,
      messages: { deleteTransactionsError: 'Could not delete', loadDataError: 'Could not load' },
    });

    const sizes = mocks.post.mock.calls.map(([, body]) => (body as { ids: string[] }).ids.length);
    expect(sizes).toEqual([1000, 1]);
  });
});
