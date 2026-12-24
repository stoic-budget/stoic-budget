import { clockToday } from '../../common/utils/workspace-clock.util';
import type { AnalysisContext, InsightCandidate } from './analyzers/analyzer.interface';

export { skipWhenUnrated } from './analyzers/unrated-rows';

/** What every analyzer of one refresh is given: the workspace's day, read once so they judge the same one. */
export async function analysisContext(
  repository: Parameters<typeof clockToday>[0],
  userId: string,
  workspaceId: string,
): Promise<AnalysisContext> {
  return { userId, workspaceId, today: await clockToday(repository, workspaceId) };
}

/** The page is advice, not a report: this many cards, however much the data supports. */
export const MAX_ADVICE_CARDS = 7;

const priorityOf = (candidate: InsightCandidate): number => {
  const priority = candidate.data?.priority;
  return typeof priority === 'number' ? priority : 0;
};

/**
 * What the Advice page shows out of everything the analyzers found: the most
 * important first, up to the cap. "Most spending has no limit" already opens
 * the form for the largest category, so the card naming that category goes.
 * An unusual category is the stronger reading of a rising one, so the rising
 * card about the same category goes too. One coin holding half the assets is
 * the plainer reading of too much at risk, so the risky-allocation card goes
 * while it stands, closed or not: a closed card must not hand its fact over.
 */
export function chooseAdviceCards(
  financial: InsightCandidate[],
  stoic: InsightCandidate[],
): InsightCandidate[] {
  const saysItAlready = stoic.some(candidate => candidate.messageKey === 'stoic.unbudgeted_share');
  const unusual = new Set(
    financial
      .filter(candidate => candidate.messageKey === 'trend.category_anomaly')
      .map(candidate => candidate.data?.categoryId),
  );
  const oneCoin = financial.some(
    candidate => candidate.messageKey === 'pattern.coin_concentration',
  );
  return [
    ...financial.filter(
      candidate =>
        !(
          (saysItAlready && candidate.messageKey === 'pattern.unbudgeted_top_category') ||
          (candidate.messageKey === 'trend.category_rising' &&
            unusual.has(candidate.data?.categoryId)) ||
          (oneCoin && candidate.messageKey === 'pattern.risky_allocation')
        ),
    ),
    ...stoic,
  ]
    .sort((a, b) => priorityOf(b) - priorityOf(a))
    .slice(0, MAX_ADVICE_CARDS);
}
