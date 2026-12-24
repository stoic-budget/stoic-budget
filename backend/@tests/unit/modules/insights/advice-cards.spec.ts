import { InsightCategory, InsightSeverity, InsightType } from '@/entities/insight.entity';
import {
  chooseAdviceCards,
  coinCardClosed,
  MAX_ADVICE_CARDS,
} from '@/modules/insights/advice-cards';
import { INSIGHT_SNOOZE_MS } from '@/modules/insights/insight-snooze';
import type { InsightCandidate } from '@/modules/insights/analyzers/analyzer.interface';

const candidate = (messageKey: InsightCandidate['messageKey'], priority: number) =>
  ({
    type: InsightType.STOIC_PLAN,
    category: InsightCategory.STOIC,
    severity: InsightSeverity.INFO,
    deduplicationKey: `${messageKey}:${priority}`,
    messageKey,
    messageParams: {},
    data: { priority },
  }) satisfies InsightCandidate;

describe('chooseAdviceCards', () => {
  it('puts the most important first, whichever analyzer found it', () => {
    const chosen = chooseAdviceCards(
      [candidate('pattern.risky_allocation', 62)],
      [candidate('stoic.shortfall', 100), candidate('stoic.rule_idle', 17)],
    );
    expect(chosen.map(item => item.messageKey)).toEqual([
      'stoic.shortfall',
      'pattern.risky_allocation',
      'stoic.rule_idle',
    ]);
  });

  it('keeps to the cap, dropping the least important', () => {
    const many = Array.from({ length: MAX_ADVICE_CARDS + 3 }, (_, index) =>
      candidate('stoic.rule_idle', index),
    );
    const chosen = chooseAdviceCards([], many);
    expect(chosen).toHaveLength(MAX_ADVICE_CARDS);
    expect(chosen.at(-1)?.data.priority).toBe(3);
  });

  it('names the unbudgeted category once, in the card that opens its form', () => {
    const top = candidate('pattern.unbudgeted_top_category', 22);
    expect(
      chooseAdviceCards([top], [candidate('stoic.unbudgeted_share', 25)]).map(
        item => item.messageKey,
      ),
    ).toEqual(['stoic.unbudgeted_share']);
    expect(chooseAdviceCards([top], [])).toEqual([top]);
  });

  it('drops the rising card for a category the unusual card already names', () => {
    const about = (
      messageKey: InsightCandidate['messageKey'],
      priority: number,
      categoryId: string,
    ) => ({ ...candidate(messageKey, priority), data: { priority, categoryId } });
    const anomaly = about('trend.category_anomaly', 60, 'category-1');
    const sameRising = about('trend.category_rising', 58, 'category-1');
    const otherRising = about('trend.category_rising', 57, 'category-2');

    expect(chooseAdviceCards([anomaly, sameRising, otherRising], [])).toEqual([
      anomaly,
      otherRising,
    ]);
    expect(chooseAdviceCards([sameRising], [])).toEqual([sameRising]);
  });

  describe('one coin and the risky-allocation card', () => {
    const coin = candidate('pattern.coin_concentration', 62);
    /** A risky card whose medium and high risk outside the crypto lines is `outside` percent. */
    const risky = (outside: number) => ({
      ...candidate('pattern.risky_allocation', 62),
      data: { priority: 62, riskyPercent: 63, riskyOutsideCrypto: outside, threshold: 20 },
    });
    const keys = (cards: InsightCandidate[]) => cards.map(item => item.messageKey);

    it('shows only the coin card when the coins alone make the risky card fire', () => {
      expect(keys(chooseAdviceCards([risky(0), coin], []))).toEqual(['pattern.coin_concentration']);
      expect(keys(chooseAdviceCards([risky(20), coin], []))).toEqual([
        'pattern.coin_concentration',
      ]);
    });

    it('shows both when other assets alone are over the risky threshold', () => {
      expect(keys(chooseAdviceCards([risky(20.01), coin], []))).toEqual([
        'pattern.risky_allocation',
        'pattern.coin_concentration',
      ]);
    });

    it('keeps a risky card about the coins away while a closed coin card is snoozed', () => {
      expect(keys(chooseAdviceCards([risky(0)], [], true))).toEqual([]);
      expect(keys(chooseAdviceCards([risky(35)], [], true))).toEqual(['pattern.risky_allocation']);
    });

    it('shows the risky card as usual with no coin card, open or closed', () => {
      expect(keys(chooseAdviceCards([risky(0)], []))).toEqual(['pattern.risky_allocation']);
    });

    it('keeps a risky card that does not say what lies outside the coins', () => {
      const plain = candidate('pattern.risky_allocation', 62);
      expect(chooseAdviceCards([plain, coin], [], true)).toEqual([plain, coin]);
    });
  });
});

describe('coinCardClosed', () => {
  it('asks for a coin card the person closed less than a snooze ago, in this workspace', async () => {
    const now = new Date('2026-12-24T08:00:00Z');
    const exists = vi.fn(async () => true);

    expect(await coinCardClosed({ exists } as never, 'user-1', 'workspace-1', now)).toBe(true);
    const [{ where }] = exists.mock.calls[0] as unknown as [{ where: Record<string, any> }];
    expect(where).toMatchObject({
      userId: 'user-1',
      workspaceId: 'workspace-1',
      messageKey: 'pattern.coin_concentration',
      isDismissed: true,
    });
    expect(where.dismissedAt).toMatchObject({
      type: 'moreThan',
      value: new Date(now.getTime() - INSIGHT_SNOOZE_MS),
    });
  });
});
