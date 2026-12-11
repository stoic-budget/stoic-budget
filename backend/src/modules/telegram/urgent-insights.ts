import { In, MoreThan, type Repository } from 'typeorm';
import { type Insight, InsightSeverity } from '../../entities/insight.entity';

/** Covers the day since the last morning run. */
const LOOK_BACK_MS = 24 * 60 * 60 * 1000;

/**
 * The warnings Telegram has not carried yet. Not only the ones this run
 * created: opening the Advice page creates them too.
 */
export async function unsentUrgentInsights(
  insights: Repository<Insight>,
  userId: string,
  workspaceId: string,
): Promise<Insight[]> {
  const recent = await insights.find({
    where: {
      userId,
      workspaceId,
      isDismissed: false,
      severity: In([InsightSeverity.WARN, InsightSeverity.CRITICAL]),
      createdAt: MoreThan(new Date(Date.now() - LOOK_BACK_MS)),
    },
    order: { createdAt: 'ASC' },
  });
  return recent.filter(insight => !insight.data?.telegramSentAt);
}

export async function markSentToTelegram(
  insights: Repository<Insight>,
  sent: Insight[],
): Promise<void> {
  const telegramSentAt = new Date().toISOString();
  for (const insight of sent) {
    await insights.update(insight.id, { data: { ...insight.data, telegramSentAt } });
  }
}
