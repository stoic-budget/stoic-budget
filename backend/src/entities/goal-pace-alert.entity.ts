import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { Goal } from './goal.entity';
import { Workspace } from './workspace.entity';

/**
 * The last thing people were told about a goal missing its date. Writing it is
 * the claim: a sweep notifies only when its conditional write went through, so
 * two backends at once tell a goal once.
 */
@Entity('goal_pace_alerts')
@Index('IDX_goal_pace_alerts_workspace', ['workspaceId'])
export class GoalPaceAlert {
  @PrimaryColumn({ name: 'goal_id', type: 'uuid' })
  goalId: string;

  @ManyToOne(() => Goal, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'goal_id' })
  goal: Relation<Goal>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  /** A `GoalPaceProblem`; null once it no longer holds. The row stays, so `sentAt` still limits the next one. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  problem: string | null;

  /** The month the goal was said to arrive in, `YYYY-MM`. */
  @Column({ name: 'forecast_month', type: 'varchar', length: 7, nullable: true })
  forecastMonth: string | null;

  @Column({ name: 'sent_at', type: 'timestamptz' })
  sentAt: Date;
}
