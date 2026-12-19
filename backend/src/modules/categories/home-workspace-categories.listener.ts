import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BUSINESS_ONLY_CATEGORY_KEYS } from '../../contracts';
import { Transaction, Workspace } from '../../entities';
import { Category } from '../../entities/category.entity';
import { readWorkspaceProfile } from '../../common/utils/workspace-profile.util';
import type { WorkspaceUpdatedEvent } from '../notifications/events/notification-events';

/**
 * A workspace that becomes a Home one while it holds no rows (onboarding picks
 * the profile after the workspace exists) gets the business-only system
 * categories turned off, as a new Home workspace does. One that already holds
 * money is left as it is.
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
    if (!event.changedFields.includes('profile')) return;
    try {
      const { workspaceId } = event;
      const workspace = await this.workspaces.findOne({ where: { id: workspaceId } });
      if (readWorkspaceProfile(workspace) !== 'home') return;
      if ((await this.transactions.count({ where: { workspaceId } })) > 0) return;
      await this.categories.update(
        { workspaceId, isSystem: true, systemKey: In([...BUSINESS_ONLY_CATEGORY_KEYS]) },
        { isEnabled: false },
      );
    } catch (error) {
      this.logger.warn(`Home categories not turned off: ${(error as Error).message}`);
    }
  }
}
