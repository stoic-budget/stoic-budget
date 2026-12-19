import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { readWorkspaceProfile } from '../../common/utils/workspace-profile.util';
import { BUSINESS_ONLY_CATEGORY_KEYS } from '../../contracts';
import { Transaction, Workspace } from '../../entities';
import { Category } from '../../entities/category.entity';
import type { WorkspaceUpdatedEvent } from '../notifications/events/notification-events';

/**
 * A workspace that becomes a Home one while it holds no rows (onboarding picks
 * the profile after the workspace exists) gets the business-only system
 * categories turned off, as a new Home workspace does. One that already holds
 * money is left as it is, and so is any category a budget, payee, subscription
 * or statement already points at. `profile:home` is added to the changed fields
 * only when the profile just turned into home, so a repeated PATCH never undoes
 * a category the person switched on.
 */
@Injectable()
export class HomeWorkspaceCategories {
  private readonly logger = new Logger(HomeWorkspaceCategories.name);

  constructor(
    @InjectRepository(Workspace) private readonly workspaces: Repository<Workspace>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
  ) {}

  @OnEvent('workspace.updated')
  async onWorkspaceUpdated(event: WorkspaceUpdatedEvent): Promise<void> {
    if (!event.changedFields.includes('profile:home')) return;
    try {
      const { workspaceId } = event;
      const workspace = await this.workspaces.findOne({ where: { id: workspaceId } });
      if (readWorkspaceProfile(workspace) !== 'home') return;
      if ((await this.transactions.count({ where: { workspaceId } })) > 0) return;
      await this.categories.query(
        `UPDATE categories c SET is_enabled = false
         WHERE c.workspace_id = $1 AND c.is_system = true AND c.system_key = ANY($2)
           AND NOT EXISTS (SELECT 1 FROM budgets x WHERE x.category_id = c.id)
           AND NOT EXISTS (SELECT 1 FROM payees x WHERE x.category_id = c.id)
           AND NOT EXISTS (SELECT 1 FROM subscriptions x WHERE x.category_id = c.id)
           AND NOT EXISTS (SELECT 1 FROM statements x WHERE x.category_id = c.id)`,
        [workspaceId, [...BUSINESS_ONLY_CATEGORY_KEYS]],
      );
    } catch (error) {
      this.logger.warn(`Home categories not turned off: ${(error as Error).message}`);
    }
  }
}
