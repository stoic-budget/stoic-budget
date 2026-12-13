import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { CategorizationRule } from '../../../entities/categorization-rule.entity';
import type { CategoryChangedEvent } from '../../notifications/events/notification-events';
import type { ClassificationResult } from '../interfaces/classification-rule.interface';

/** Whether a rule's result still does anything to a row. */
export function resultHasEffect(result: ClassificationResult): boolean {
  return Object.entries(result).some(([key, value]) => {
    if (value === undefined || value === '') return false;
    if (key === 'excludeFromBudgets') return value === true;
    if (Array.isArray(value)) return value.length > 0;
    // `ownerMemberId: null` hands the row to the household: a real effect.
    return value !== null || key === 'ownerMemberId';
  });
}

/**
 * A deleted category leaves the rules that filed into it: they lose the
 * category, and one left doing nothing at all is switched off, instead of
 * staying active and "applying" with no effect (#1362).
 */
@Injectable()
export class RuleCategoryRemovalListener {
  private readonly logger = new Logger(RuleCategoryRemovalListener.name);

  constructor(
    @InjectRepository(CategorizationRule)
    private readonly ruleRepository: Repository<CategorizationRule>,
  ) {}

  @OnEvent('category.changed')
  async onCategoryChanged(event: CategoryChangedEvent): Promise<void> {
    if (event.action !== 'deleted') return;
    await this.releaseRules(event.workspaceId, event.categoryId).catch((error: unknown) =>
      this.logger.error(
        `Could not release the rules of deleted category ${event.categoryId}`,
        error instanceof Error ? error.stack : String(error),
      ),
    );
  }

  async releaseRules(workspaceId: string, categoryId: string): Promise<number> {
    const rules = await this.ruleRepository
      .createQueryBuilder('rule')
      .where('rule.workspaceId = :workspaceId', { workspaceId })
      .andWhere("rule.result ->> 'categoryId' = :categoryId", { categoryId })
      .getMany();
    for (const rule of rules) {
      const { categoryId: _removed, ...rest } = rule.result;
      rule.result = rest;
      if (!resultHasEffect(rest)) rule.isActive = false;
    }
    await this.ruleRepository.save(rules);
    return rules.length;
  }
}
