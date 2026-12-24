import { MoreThan, type Repository } from 'typeorm';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { Insight } from '../../entities/insight.entity';
import type { AnalysisContext, InsightCandidate } from './analyzers/analyzer.interface';
import { INSIGHT_SNOOZE_MS } from './insight-snooze';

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
 * the plainer reading of too much at risk: a risky-allocation card that only
 * the coins make fire goes while the coin card stands, and while a closed coin
 * card is snoozed, so a close does not hand the fact over. A risky card about
 * other assets as well stays beside it.
 */
export function chooseAdviceCards(
  financial: InsightCandidate[],
  stoic: InsightCandidate[],
  coinClosed = false,
): InsightCandidate[] {
  const saysItAlready = stoic.some(candidate => candidate.messageKey === 'stoic.unbudgeted_share');
  const unusual = new Set(
    financial
      .filter(candidate => candidate.messageKey === 'trend.category_anomaly')
      .map(candidate => candidate.data?.categoryId),
  );
  const oneCoin =
    coinClosed ||
    financial.some(candidate => candidate.messageKey === 'pattern.coin_concentration');
  return [
    ...financial.filter(
      candidate =>
        !(
          (saysItAlready && candidate.messageKey === 'pattern.unbudgeted_top_category') ||
          (candidate.messageKey === 'trend.category_rising' &&
            unusual.has(candidate.data?.categoryId)) ||
          (oneCoin && onlyAboutCoins(candidate))
        ),
    ),
    ...stoic,
  ]
    .sort((a, b) => priorityOf(b) - priorityOf(a))
    .slice(0, MAX_ADVICE_CARDS);
}

/** A risky-allocation card that stays under its own threshold once the crypto lines are left out. */
function onlyAboutCoins(candidate: InsightCandidate): boolean {
  const outside = candidate.data?.riskyOutsideCrypto;
  const threshold = candidate.data?.threshold;
  return (
    candidate.messageKey === 'pattern.risky_allocation' &&
    typeof outside === 'number' &&
    typeof threshold === 'number' &&
    outside <= threshold
  );
}

/** Whether the person closed a one-coin card and its snooze still runs. */
export function coinCardClosed(
  repository: Repository<Insight>,
  userId: string,
  workspaceId: string,
  now = new Date(),
): Promise<boolean> {
  return repository.exists({
    where: {
      userId,
      workspaceId,
      messageKey: 'pattern.coin_concentration',
      isDismissed: true,
      dismissedAt: MoreThan(new Date(now.getTime() - INSIGHT_SNOOZE_MS)),
    },
  });
}
