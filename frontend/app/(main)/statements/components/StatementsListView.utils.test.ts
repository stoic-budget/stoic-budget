import { describe, expect, it } from 'vitest';
import { formatStoredDate } from '@/app/lib/user-format-store';
import {
  buildStatementRequestParams,
  deriveVisibleFilterScreens,
  filterByApproved,
  formatStatementDate,
  isDocumentApproved,
  isReceiptDerivedStatement,
  paginateStatements,
  reconcileFiltersWithColumns,
  resolvePendingReview,
  resolveStatementAddedTime,
  resolveStatementSortDate,
  resolveStatementViewAction,
} from './StatementsListView.utils';
import { DEFAULT_STATEMENT_FILTERS } from './filters/statement-filters';

describe('StatementsListView utils', () => {
  it('orders a parsed statement by when it was uploaded, not by its period', () => {
    const uploaded = '2026-10-27T17:00:00.000Z';
    const statement = {
      id: 'statement-1',
      status: 'parsed',
      createdAt: uploaded,
      statementDateFrom: '2023-01-06',
      statementDateTo: '2023-02-05',
    };
    expect(resolveStatementAddedTime(statement)).toBe(Date.parse(uploaded));
    // A period end is a calendar day: local midnight of that day, wherever the browser is.
    expect(resolveStatementSortDate(statement)).toBe(new Date(2023, 1, 5).getTime());
  });

  it('shows a receipt under the day on the receipt, while it stays ordered by when it was uploaded', () => {
    const uploaded = '2026-12-23T10:00:00.000Z';
    const receipt = {
      id: 'receipt-1',
      source: 'scan',
      status: 'completed',
      createdAt: uploaded,
      receivedAt: uploaded,
      parsedData: { date: '2026-11-14', vendor: 'ACME Store', amount: 50 },
    };
    expect(formatStatementDate(receipt)).toBe(formatStoredDate(new Date(2026, 10, 14)));
    expect(resolveStatementSortDate(receipt)).toBe(new Date(2026, 10, 14).getTime());
    expect(resolveStatementAddedTime(receipt)).toBe(Date.parse(uploaded));
    // No day read off the receipt: the upload day is all there is.
    const undated = { ...receipt, parsedData: { vendor: 'ACME Store', amount: 50 } };
    expect(formatStatementDate(undated)).toBe(formatStoredDate(new Date(uploaded)));
  });

  it('builds statement request params from search and applied filters without server pagination', () => {
    const result = buildStatementRequestParams({
      appliedFilters: {
        ...DEFAULT_STATEMENT_FILTERS,
        type: 'pdf',
        statuses: ['processing'],
        date: { mode: 'on', date: '2026-03-01' },
        keywords: 'alex',
        amountMin: 10,
        approved: true,
        groupBy: 'amount',
        has: ['errors'],
        currencies: ['KZT'],
        exported: false,
        limit: 25,
      },
      search: '',
    });

    expect(result).toEqual({
      type: 'pdf',
      statuses: ['processing'],
      dateMode: 'on',
      dateFrom: '2026-03-01',
      keywords: 'alex',
      amountMin: 10,
      limit: 25,
      approved: true,
      groupBy: 'amount',
      has: ['errors'],
      currencies: ['KZT'],
      exported: false,
    });
  });

  it('omits ui-only receipt source types from server request params', () => {
    const result = buildStatementRequestParams({
      appliedFilters: {
        ...DEFAULT_STATEMENT_FILTERS,
        type: 'receipt',
        statuses: ['processing'],
      },
      search: '',
    });

    expect(result).toEqual({
      statuses: ['processing'],
    });
  });

  it('includes route category filters in server request params', () => {
    const result = buildStatementRequestParams({
      appliedFilters: DEFAULT_STATEMENT_FILTERS,
      categoryId: 'uncategorized',
      search: '',
    });

    expect(result).toEqual({
      categoryId: 'uncategorized',
    });
  });

  it('omits the ui-only receipt bank filter from server request params', () => {
    const result = buildStatementRequestParams({
      appliedFilters: {
        ...DEFAULT_STATEMENT_FILTERS,
        from: ['bank:receipt', 'bank:kaspi', 'user:user-1'],
        to: ['bank:receipt', 'user:user-2'],
      },
      search: '',
    });

    expect(result).toEqual({
      from: ['bank:kaspi', 'user:user-1'],
      to: ['user:user-2'],
    });
  });

  it('treats receipt-scan statement rows as derived even when source is missing', () => {
    expect(
      isReceiptDerivedStatement({
        parsingDetails: {
          detectedBy: 'receipt-scan',
          importPreview: {
            source: 'receipt-scan',
          },
        },
      }),
    ).toBe(true);
  });

  it('does not treat regular statement rows as derived receipt scans', () => {
    expect(
      isReceiptDerivedStatement({
        parsingDetails: {
          detectedBy: 'bank-statement',
          importPreview: {
            source: 'statement-upload',
          },
        },
      }),
    ).toBe(false);
  });

  it('routes local store receipts to the dedicated receipt details page', () => {
    expect(
      resolveStatementViewAction({
        id: 'receipt-1',
        statementId: 'statement-1',
        source: 'scan',
        status: 'draft',
      }),
    ).toEqual({
      type: 'route',
      href: '/storage/receipts/receipt-1',
    });
  });

  it('routes a needs_review statement to the edit page where it can be confirmed', () => {
    expect(
      resolveStatementViewAction({
        id: 'statement-1',
        source: 'statement',
        status: 'needs_review',
      }),
    ).toEqual({
      type: 'route',
      href: '/statements/statement-1/edit',
    });
  });

  it('still routes an unparsed statement to storage', () => {
    expect(
      resolveStatementViewAction({
        id: 'statement-2',
        source: 'statement',
        status: 'uploaded',
      }),
    ).toEqual({
      type: 'route',
      href: '/storage/statement-2',
    });
  });

  it('paginates filtered statements on the client', () => {
    const result = paginateStatements(
      [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }, { id: '5' }],
      2,
      2,
    );

    expect(result).toEqual([{ id: '3' }, { id: '4' }]);
  });

  it('derives visible filter screens from currently visible columns', () => {
    const result = deriveVisibleFilterScreens([
      { id: 'receipt', visible: true },
      { id: 'amount', visible: true },
      { id: 'approved', visible: false },
    ]);

    expect(result).toEqual([
      'amount',
      'amountView',
      'date',
      'groupBy',
      'has',
      'keywords',
      'limit',
      'status',
      'subscription',
      'type',
    ]);
  });

  it('reconciles applied and draft filters when columns hide optional filters', () => {
    const result = reconcileFiltersWithColumns({
      columns: [
        { id: 'receipt', label: 'Receipt', visible: true, order: 0 },
        { id: 'amount', label: 'Amount', visible: false, order: 2 },
        { id: 'approved', label: 'Approved', visible: false, order: 3 },
      ],
      appliedFilters: {
        ...DEFAULT_STATEMENT_FILTERS,
        amountMin: 10,
        amountMax: 100,
        approved: true,
        keywords: 'keep',
      },
      draftFilters: {
        ...DEFAULT_STATEMENT_FILTERS,
        amountMin: 10,
        amountMax: 100,
        approved: true,
        keywords: 'keep',
      },
    });

    expect(result.allowedFilterKeys).toEqual([
      'date',
      'exported',
      'groupBy',
      'has',
      'keywords',
      'limit',
      'paid',
      'statuses',
      'subscription',
      'type',
    ]);
    expect(result.nextAppliedFilters).toEqual({
      ...DEFAULT_STATEMENT_FILTERS,
      keywords: 'keep',
    });
    expect(result.nextDraftFilters).toEqual({
      ...DEFAULT_STATEMENT_FILTERS,
      keywords: 'keep',
    });
  });

  describe('resolvePendingReview', () => {
    const counts = { 'statement-1': 3 };

    it("counts a statement's rows still waiting in Review", () => {
      expect(resolvePendingReview({ id: 'statement-1', status: 'completed' }, false, counts)).toBe(3);
      expect(resolvePendingReview({ id: 'statement-2', status: 'completed' }, false, counts)).toBe(0);
    });

    it('counts a receipt as one until it is approved, rejected or failed', () => {
      for (const status of ['new', 'parsed', 'needs_review', 'draft', 'reviewed']) {
        expect(resolvePendingReview({ id: 'r', status }, true, counts)).toBe(1);
      }
      for (const status of ['approved', 'rejected', 'failed']) {
        expect(resolvePendingReview({ id: 'r', status }, true, counts)).toBe(0);
      }
    });
  });

  describe('isDocumentApproved', () => {
    it('reads a receipt by its own status, not by a parse status', () => {
      expect(isDocumentApproved('approved', true, 0)).toBe(true);
      for (const status of ['draft', 'new', 'parsed', 'needs_review', 'rejected', 'completed']) {
        expect(isDocumentApproved(status, true, 0)).toBe(false);
      }
    });

    it('counts a parsed statement as approved only once Review holds none of its rows', () => {
      expect(isDocumentApproved('completed', false, 0)).toBe(true);
      expect(isDocumentApproved('COMPLETED', false, 0)).toBe(true);
      expect(isDocumentApproved('completed', false, 2)).toBe(false);
      expect(isDocumentApproved('uploaded', false, 0)).toBe(false);
      expect(isDocumentApproved('error', false, 0)).toBe(false);
    });
  });

  describe('filterByApproved', () => {
    const documents = [
      { id: 'receipt-approved', status: 'approved', source: 'scan' },
      { id: 'receipt-draft', status: 'draft', source: 'scan' },
      { id: 'statement-done', status: 'completed', source: 'statement' },
      { id: 'statement-waiting', status: 'completed', source: 'statement' },
      { id: 'statement-uploading', status: 'uploaded', source: 'statement' },
    ];
    const reviewCounts = { 'statement-waiting': 2 };
    const ids = (approved: boolean | null) =>
      filterByApproved(documents, approved, reviewCounts).map(document => document.id);

    it('keeps approved receipts and statements Review is done with', () => {
      expect(ids(true)).toEqual(['receipt-approved', 'statement-done']);
    });

    it('keeps drafts, statements with rows in Review and unparsed files as not approved', () => {
      expect(ids(false)).toEqual(['receipt-draft', 'statement-waiting', 'statement-uploading']);
    });

    it('leaves the list alone without the filter', () => {
      expect(ids(null)).toHaveLength(documents.length);
    });
  });
});
