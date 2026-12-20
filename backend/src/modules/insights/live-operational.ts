import { type Insight, InsightCategory } from '../../entities/insight.entity';
import { analysisContext } from './advice-cards';
import type { InsightCandidate } from './analyzers/analyzer.interface';
import type { OperationalAnalyzer } from './analyzers/operational.analyzer';
import { refreshedData } from './insight-data';
import { renderInsight } from './insight-translations';

/**
 * The work insights (rows to confirm, to file, duplicates) as the rows stand now.
 * They are written by a refresh that runs once a day, but every confirm, edit or
 * delete moves their number, and the strip above the pages reads them: a stored
 * row would keep yesterday's count. So a read counts again with the analyzer's
 * own queries (the Review queue's), takes the number into the data and the text,
 * and leaves out a row whose condition no longer holds. Advice rows are untouched.
 */
export async function liveWork(
  items: Insight[],
  reader: { userId: string; workspaceId: string; locale?: string },
  analyzer: OperationalAnalyzer,
  insights: Parameters<typeof analysisContext>[0],
): Promise<{ items: Insight[]; dropped: number }> {
  const isWork = (item: Insight) =>
    item.category === InsightCategory.OPERATIONAL && Boolean(item.deduplicationKey);
  if (!items.some(isWork)) {
    return { items, dropped: 0 };
  }
  const context = await analysisContext(insights, reader.userId, reader.workspaceId);
  const candidates = await analyzer.analyze(context);
  const now = new Map(candidates.map(candidate => [candidate.deduplicationKey, candidate]));
  const live: Insight[] = [];
  for (const item of items) {
    const candidate = isWork(item) ? now.get(item.deduplicationKey as string) : undefined;
    if (!isWork(item)) {
      live.push(item);
    } else if (candidate) {
      live.push(recounted(item, candidate, reader.locale));
    }
  }
  return { items: live, dropped: items.length - live.length };
}

function recounted(
  item: Insight,
  candidate: InsightCandidate,
  locale: string | undefined,
): Insight {
  const renderLocale = locale ?? String(item.messageParams?.locale ?? 'en');
  const params = { ...candidate.messageParams, locale: renderLocale };
  const text = renderInsight(renderLocale, candidate.messageKey, params);
  return {
    ...item,
    ...text,
    messageKey: candidate.messageKey,
    messageParams: params,
    data: refreshedData(item.data, candidate.data),
  } as Insight;
}
