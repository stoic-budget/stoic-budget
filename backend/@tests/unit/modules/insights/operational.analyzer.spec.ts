import { InsightType } from '@/entities/insight.entity';
import {
  rowAwaitingCategorySql,
  UNCATEGORIZED_SQL_PARAMS,
} from '@/modules/categories/uncategorized-category';
import { OperationalAnalyzer } from '@/modules/insights/analyzers/operational.analyzer';

function createCountQueryBuilder(count: number, rawSums: unknown[] = []) {
  const builder = {
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getCount: vi.fn().mockResolvedValue(count),
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    getRawMany: vi.fn().mockResolvedValue(rawSums),
  };

  return builder;
}

describe('OperationalAnalyzer', () => {
  const transactionRepository = {
    createQueryBuilder: vi.fn(),
  } as any;

  let analyzer: OperationalAnalyzer;

  beforeEach(() => {
    vi.clearAllMocks();
    analyzer = new OperationalAnalyzer(transactionRepository);
  });

  it('returns operational insight candidates when thresholds are exceeded', async () => {
    transactionRepository.createQueryBuilder
      .mockReturnValueOnce(createCountQueryBuilder(64))
      .mockReturnValueOnce(createCountQueryBuilder(12))
      .mockReturnValueOnce(createCountQueryBuilder(3))
      .mockReturnValueOnce(createCountQueryBuilder(0));

    const results = await analyzer.analyze({
      userId: 'user-1',
      workspaceId: 'workspace-1',
    });

    expect(results).toHaveLength(3);
    expect(results.map(item => item.type)).toEqual([
      InsightType.UNAPPROVED_COUNT,
      InsightType.UNCATEGORIZED_COUNT,
      InsightType.DUPLICATE_DETECTED,
    ]);
    expect(results.map(item => 'messageParams' in item && item.messageParams.count)).toEqual([
      64, 12, 3,
    ]);
  });

  it('says what the rows waiting in Review would add to the figures, per currency', async () => {
    const sums = [
      { currency: 'USD', income: '2400.0000', spending: '0' },
      { currency: 'CAD', income: '1800', spending: '35.5' },
      { currency: 'EUR', income: '0', spending: '0' },
    ];
    for (const builder of [
      createCountQueryBuilder(5),
      createCountQueryBuilder(0),
      createCountQueryBuilder(0),
      createCountQueryBuilder(0, sums),
    ]) {
      transactionRepository.createQueryBuilder.mockReturnValueOnce(builder);
    }

    const [unapproved] = await analyzer.analyze({ userId: 'user-1', workspaceId: 'workspace-1' });

    // Sorted by currency, never summed across, a currency with nothing in it left out.
    expect('data' in unapproved && unapproved.data).toEqual({
      count: 5,
      leftOut: [
        { currency: 'CAD', income: 1800, spending: 35.5 },
        { currency: 'USD', income: 2400, spending: 0 },
      ],
    });
  });

  it("leaves transfers and other members' private rows out of what it names", async () => {
    const sums = createCountQueryBuilder(0, []);
    for (const builder of [
      createCountQueryBuilder(5),
      createCountQueryBuilder(0),
      createCountQueryBuilder(0),
      sums,
    ]) {
      transactionRepository.createQueryBuilder.mockReturnValueOnce(builder);
    }

    await analyzer.analyze({ userId: 'user-1', workspaceId: 'workspace-1' });

    expect(sums.andWhere).toHaveBeenCalledWith('t.transferPairId IS NULL');
    expect(sums.andWhere).toHaveBeenCalledWith('t.isPrivate = false');
  });

  it("counts with the Review queue's own queries, so the number matches what Review lists", async () => {
    const builders = [64, 12, 3, 0].map(count => createCountQueryBuilder(count));
    for (const builder of builders) {
      transactionRepository.createQueryBuilder.mockReturnValueOnce(builder);
    }

    await analyzer.analyze({ userId: 'user-1', workspaceId: 'workspace-1' });

    // Rows of a trashed statement are not waiting for anyone (unconfirmed, duplicates)…
    for (const builder of [builders[0], builders[2]]) {
      expect(builder.andWhere).toHaveBeenCalledWith('(t.statementId IS NULL OR s.deletedAt IS NULL)');
    }
    // …and a transfer has no category to give (uncategorized), by the shared rule.
    expect(builders[1].andWhere).toHaveBeenCalledWith(
      rowAwaitingCategorySql('t'),
      UNCATEGORIZED_SQL_PARAMS,
    );
  });

  it('returns no candidates when counts do not pass thresholds', async () => {
    transactionRepository.createQueryBuilder
      .mockReturnValueOnce(createCountQueryBuilder(0))
      .mockReturnValueOnce(createCountQueryBuilder(5))
      .mockReturnValueOnce(createCountQueryBuilder(0));

    const results = await analyzer.analyze({
      userId: 'user-1',
      workspaceId: null,
    });

    expect(results).toHaveLength(0);
  });
});
