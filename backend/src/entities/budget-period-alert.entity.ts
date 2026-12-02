import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { Budget } from './budget.entity';
import { Workspace } from './workspace.entity';

/**
 * A closed period of a budget that a "was exceeded" notice already named
 * (#663). The key is the claim: a check inserts its periods and notifies only
 * the ones it inserted, so two checks at once, in one process or two, name a
 * period once. A current period's alerts are the budget's own flags instead.
 */
@Entity('budget_period_alerts')
export class BudgetPeriodAlert {
  @PrimaryColumn({ name: 'budget_id', type: 'uuid' })
  budgetId: string;

  /** The period's first day. */
  @PrimaryColumn({ name: 'period_start', type: 'date' })
  periodStart: string;

  @ManyToOne(() => Budget, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'budget_id' })
  budget: Relation<Budget>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
