import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { MONEY_SCALE } from '../common/utils/money-scale.util';
import { User } from './user.entity';
import { Wallet } from './wallet.entity';
import { Workspace } from './workspace.entity';

/**
 * A savings goal. How much has been put aside is never stored on the goal —
 * it is the sum of its contributions, computed on read, so the number cannot
 * drift away from the log it is supposed to summarise (see
 * .claude/rules/database.md on deriving balances from an immutable log).
 */
@Entity('goals')
@Index('IDX_goals_workspace_created', ['workspaceId', 'createdAt'])
export class Goal {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @Column({ length: 150 })
  name: string;

  @Column({ name: 'target_amount', type: 'decimal', ...MONEY_SCALE })
  targetAmount: number;

  @Column()
  currency: string;

  @Column({ name: 'target_date', type: 'date', nullable: true })
  targetDate: string | null;

  /**
   * The goal's picture. Exactly one of these is set: `coverPreset` names a
   * bundled tile the client draws itself, `coverFile` names a photo copied
   * into the uploads directory. The attribution pair belongs to the photo —
   * a CC-BY image may not be shown without naming its author and licence.
   */
  @Column({ name: 'cover_preset', type: 'varchar', length: 40, nullable: true })
  coverPreset: string | null;

  @Column({ name: 'cover_file', type: 'varchar', length: 120, nullable: true })
  coverFile: string | null;

  @Column({ name: 'cover_attribution', type: 'varchar', length: 400, nullable: true })
  coverAttribution: string | null;

  @Column({ name: 'cover_source_url', type: 'varchar', length: 500, nullable: true })
  coverSourceUrl: string | null;

  /**
   * The account this goal follows: while it is set and the account is active,
   * the goal's progress is that account's balance and its contributions are
   * kept but not counted. Deleting the account sets it back to NULL.
   */
  @ManyToOne(() => Wallet, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'wallet_id' })
  wallet: Relation<Wallet | null>;

  @Index('IDX_goals_wallet', { where: '"wallet_id" IS NOT NULL' })
  @Column({ name: 'wallet_id', type: 'uuid', nullable: true })
  walletId: string | null;

  /**
   * When someone marked the goal done; null while it is open. Set by hand only:
   * a goal following an account loses its progress once the money is spent.
   */
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @OneToMany(
    () => GoalContribution,
    contribution => contribution.goal,
  )
  contributions: Relation<GoalContribution[]>;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy: Relation<User | null>;

  @Column({ name: 'created_by_id', type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}

/**
 * One movement toward a goal. Deposits are positive, withdrawals negative —
 * a contribution is never edited or reversed in place, the correction is
 * another row.
 */
@Entity('goal_contributions')
@Index('IDX_goal_contributions_goal_date', ['goalId', 'contributionDate'])
@Index('UQ_goal_contributions_transaction', ['transactionId'], {
  unique: true,
  where: '"transaction_id" IS NOT NULL',
})
export class GoalContribution {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(
    () => Goal,
    goal => goal.contributions,
    { onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'goal_id' })
  goal: Relation<Goal>;

  @Column({ name: 'goal_id', type: 'uuid' })
  goalId: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @Column({ type: 'decimal', ...MONEY_SCALE })
  amount: number;

  @Column({ name: 'contribution_date', type: 'date' })
  contributionDate: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note: string | null;

  /**
   * The transaction this movement mirrors: income in, expense out. One
   * transaction counts toward one goal at most, so a receipt and its bank row
   * cannot both be counted. Unlinking deletes the row.
   */
  @Column({ name: 'transaction_id', type: 'uuid', nullable: true })
  transactionId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy: Relation<User | null>;

  @Column({ name: 'created_by_id', type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
