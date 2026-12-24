import { PayableDirection } from '@/entities/payable.entity';
import { ReceiptSource } from '@/entities/receipt.entity';
import { SearchService } from '@/modules/search/search.service';

const createQueryBuilderMock = (rows: unknown[]) => ({
  innerJoinAndSelect: vi.fn().mockReturnThis(),
  leftJoinAndSelect: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  andWhere: vi.fn().mockReturnThis(),
  orderBy: vi.fn().mockReturnThis(),
  take: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  getMany: vi.fn().mockResolvedValue(rows),
  getRawMany: vi.fn().mockResolvedValue(rows.map(row => ({ id: (row as { id?: string }).id }))),
});

const createRepoMock = (rows: unknown[] = []) =>
  ({
    query: vi.fn().mockResolvedValue([{ hidden: false }]),
    createQueryBuilder: vi.fn(() => createQueryBuilderMock(rows)),
    find: vi.fn().mockResolvedValue(rows),
  }) as any;

const scanDetails = { detectedBy: 'receipt-scan' };

describe('SearchService', () => {
  it('ignores queries shorter than two characters without touching the database', async () => {
    const transactionRepo = createRepoMock();
    const service = new SearchService(
      transactionRepo,
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
    );

    const result = await service.search('ws-1', ' a ');

    expect(result.results).toEqual([]);
    expect(transactionRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('searches for the typed text: LIKE wildcards in it are escaped', async () => {
    const queryBuilder = createQueryBuilderMock([]);
    const categoryRepo = { ...createRepoMock(), createQueryBuilder: vi.fn(() => queryBuilder) };
    const service = new SearchService(
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
      categoryRepo,
      createRepoMock(),
    );

    await service.search('ws-1', '100%_A\\b');

    expect(queryBuilder.andWhere).toHaveBeenCalledWith(expect.stringContaining('LIKE :needle'), {
      needle: '%100\\%\\_a\\\\b%',
    });
  });

  it('labels receivables separately from payables and routes them to their own page', async () => {
    const payableRepo = createRepoMock([
      { id: 'p-1', vendor: 'Owes Us Ltd', comment: null, direction: PayableDirection.RECEIVABLE },
      { id: 'p-2', vendor: 'We Owe Ltd', comment: null, direction: PayableDirection.PAYABLE },
    ]);
    const service = new SearchService(
      createRepoMock(),
      createRepoMock(),
      payableRepo,
      createRepoMock(),
      createRepoMock(),
    );

    const result = await service.search('ws-1', 'ltd');

    expect(result.results).toEqual([
      {
        kind: 'receivable',
        id: 'p-1',
        title: 'Owes Us Ltd',
        subtitle: null,
        href: '/statements/receive',
        document: null,
        transaction: null,
      },
      {
        kind: 'payable',
        id: 'p-2',
        title: 'We Owe Ltd',
        subtitle: null,
        href: '/statements/pay',
        document: null,
        transaction: null,
      },
    ]);
  });

  it('tells rows of one name apart by day, signed amount and account', async () => {
    const transactionRepo = createRepoMock([
      {
        id: 't-1',
        statement: null,
        wallet: { name: 'Everyday Card' },
        transactionDate: '2026-11-12',
        counterpartyName: 'Example Cafe',
        paymentPurpose: 'Example Cafe',
        transactionType: 'expense',
        debit: '4.50',
        credit: null,
        amount: '4.50',
        currency: 'GBP',
      },
      {
        id: 't-2',
        statement: null,
        wallet: null,
        transactionDate: '2026-10-03',
        counterpartyName: 'Example Cafe',
        paymentPurpose: 'Refund for a cold latte',
        transactionType: 'income',
        debit: null,
        credit: null,
        amount: '3.20',
        currency: 'EUR',
      },
    ]);
    const service = new SearchService(
      transactionRepo,
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
    );

    const [first, second] = (await service.search('ws-1', 'cafe')).results;

    expect(first.transaction).toEqual({ date: '2026-11-12', amount: -4.5, currency: 'GBP', account: 'Everyday Card' });
    // A purpose that only repeats the name says nothing.
    expect(first.subtitle).toBeNull();
    expect(second.transaction).toEqual({ date: '2026-10-03', amount: 3.2, currency: 'EUR', account: null });
    expect(second.subtitle).toBe('Refund for a cold latte');
  });

  it('opens every found row on the transactions list of its month, narrowed to it and ringed', async () => {
    const transactionRepo = createRepoMock([
      // Booked from a receipt: no statement, no account.
      { id: 't-1', statement: null, walletId: null, transactionDate: '2026-11-20', counterpartyName: 'ACME Store - Wireless Buds', paymentPurpose: '', currency: 'GBP' },
      { id: 't-2', statementId: 's-9', statement: { id: 's-9', fileName: 'march.pdf', status: 'completed', parsingDetails: null }, transactionDate: '2026-03-02', counterpartyName: 'Lidl', paymentPurpose: 'Groceries', currency: 'EUR' },
    ]);
    // The statement's rows are all the viewer's to read.
    const statementRepo = {
      query: vi.fn().mockResolvedValue([{ hidden: false }]),
      createQueryBuilder: vi.fn(() => ({
        ...createQueryBuilderMock([]),
        getRawMany: vi.fn().mockResolvedValue([{ id: 's-9' }]),
      })),
    } as any;
    const service = new SearchService(
      transactionRepo,
      statementRepo,
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
    );

    const result = await service.search('ws-1', 'acme');

    const [receiptRow, statementRow] = result.results.map(hit => new URL(hit.href, 'https://app.example.com'));
    expect(receiptRow.pathname).toBe('/statements/transactions');
    expect(Object.fromEntries(receiptRow.searchParams)).toEqual({
      month: '2026-11',
      q: 'ACME Store - Wireless Buds',
      focus: 'transaction:t-1',
    });
    expect(statementRow.pathname).toBe('/statements/transactions');
    expect(Object.fromEntries(statementRow.searchParams)).toEqual({ month: '2026-03', q: 'Lidl', focus: 'transaction:t-2' });
    // The statement is still what holding Space previews.
    expect(result.results[1].document).toEqual({ source: 'statement', id: 's-9', fileName: 'march.pdf' });
  });

  it('names the workspace month the row falls in when months start on another day', async () => {
    const transactionRepo = createRepoMock([
      { id: 't-1', statement: null, transactionDate: '2026-11-28', counterpartyName: 'Example Cafe', paymentPurpose: '', currency: 'EUR' },
    ]);
    const payPeriods = { contextFor: vi.fn().mockResolvedValue({ monthStart: { kind: 'day', day: 25 } }) } as any;
    const service = new SearchService(
      transactionRepo,
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
      payPeriods,
    );

    const [hit] = (await service.search('ws-1', 'cafe')).results;

    expect(payPeriods.contextFor).toHaveBeenCalledWith('ws-1');
    // From the 25th, a period is named after the month it ends in: 28 November is in "December".
    expect(new URL(hit.href, 'https://app.example.com').searchParams.get('month')).toBe('2026-12');
  });

  it('previews no generated file for a row typed in by hand without one', async () => {
    const transactionRepo = createRepoMock([
      {
        id: 't-1',
        statementId: 's-1',
        statement: { id: 's-1', fileName: 'manual-expense-1798001732089.csv', status: 'completed', parsingDetails: { detectedBy: 'manual-expense' } },
        transactionDate: '2026-11-02',
        counterpartyName: 'Example Cafe',
        paymentPurpose: '',
        currency: 'EUR',
      },
    ]);
    // Its rows are the viewer's to read: only the file being generated keeps the preview away.
    const statementRepo = {
      query: vi.fn().mockResolvedValue([{ hidden: false }]),
      createQueryBuilder: vi.fn(() => ({
        ...createQueryBuilderMock([]),
        getRawMany: vi.fn().mockResolvedValue([{ id: 's-1' }]),
      })),
    } as any;
    const service = new SearchService(
      transactionRepo,
      statementRepo,
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
    );

    const [hit] = (await service.search('ws-1', 'cafe')).results;

    expect(hit.document).toBeNull();
    expect(hit.href).not.toContain('/statements/s-1');
  });

  it('returns the five latest uploads of the workspace, newest first', async () => {
    const builder = createQueryBuilderMock([
      { id: 's-1', fileName: 'receipt-scan.jpg', bankName: null, status: 'uploaded' },
      { id: 's-2', fileName: 'march.pdf', bankName: 'Kaspi', status: 'parsed' },
    ]);
    const statementRepo = {
      query: vi.fn().mockResolvedValue([{ hidden: false }]),
      createQueryBuilder: vi.fn(() => builder),
    } as any;
    const transactionRepo = createRepoMock();
    const service = new SearchService(
      transactionRepo,
      statementRepo,
      createRepoMock(),
      createRepoMock(),
      createRepoMock(),
    );

    const result = await service.recent('ws-1');

    expect(builder.where).toHaveBeenCalledWith('s.workspaceId = :workspaceId', {
      workspaceId: 'ws-1',
    });
    expect(builder.andWhere).toHaveBeenCalledWith('s.deletedAt IS NULL');
    expect(builder.orderBy).toHaveBeenCalledWith('s.createdAt', 'DESC');
    expect(builder.take).toHaveBeenCalledWith(5);
    expect(transactionRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(result).toEqual({
      query: '',
      results: [
        {
          kind: 'statement',
          id: 's-1',
          title: 'receipt-scan.jpg',
          subtitle: null,
          href: '/storage/s-1',
          document: { source: 'statement', id: 's-1', fileName: 'receipt-scan.jpg' },
          transaction: null,
        },
        {
          kind: 'statement',
          id: 's-2',
          title: 'march.pdf',
          subtitle: 'Kaspi',
          href: '/statements/s-2/edit',
          document: { source: 'statement', id: 's-2', fileName: 'march.pdf' },
          transaction: null,
        },
      ],
    });
  });

  it('opens a scan on its receipt, as the Documents list does, not on its hidden statement', async () => {
    const statementRepo = createRepoMock([
      { id: 's-scan', fileName: 'other', status: 'completed', parsingDetails: scanDetails },
      { id: 's-mail', fileName: 'mail', status: 'completed', parsingDetails: scanDetails },
      { id: 's-bank', fileName: 'other bank', status: 'completed', parsingDetails: null },
    ]);
    const receiptRepo = createRepoMock([
      { id: 'r-1', statementId: 's-scan', source: ReceiptSource.SCAN },
      { id: 'r-2', statementId: 's-mail', source: ReceiptSource.IMAP },
    ]);
    const service = new SearchService(
      createRepoMock(),
      statementRepo,
      createRepoMock(),
      createRepoMock(),
      receiptRepo,
    );

    const result = await service.search('ws-1', 'other');

    expect(result.results.map(item => item.href)).toEqual([
      '/storage/receipts/r-1',
      '/storage/receipts/r-2',
      '/statements/s-bank/edit',
    ]);
    // The preview shows the same file the click opens.
    expect(result.results.map(item => item.document)).toEqual([
      { source: 'receipt', id: 'r-1', fileName: 'other' },
      { source: 'receipt', id: 'r-2', fileName: 'mail' },
      { source: 'statement', id: 's-bank', fileName: 'other bank' },
    ]);
    // Only scans are looked up, and only inside the workspace.
    expect(receiptRepo.find).toHaveBeenCalledTimes(1);
    const { where } = receiptRepo.find.mock.calls[0][0];
    expect(where.workspaceId).toBe('ws-1');
    expect(where.statementId.value).toEqual(['s-scan', 's-mail']);
  });

  it('skips the receipt lookup when nothing found is a scan', async () => {
    const receiptRepo = createRepoMock();
    const service = new SearchService(
      createRepoMock(),
      createRepoMock([{ id: 's-1', fileName: 'march.pdf', status: 'parsed', parsingDetails: {} }]),
      createRepoMock(),
      createRepoMock(),
      receiptRepo,
    );

    await service.search('ws-1', 'march');

    expect(receiptRepo.find).not.toHaveBeenCalled();
  });
});
