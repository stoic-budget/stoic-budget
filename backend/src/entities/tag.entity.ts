import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import type { Receipt } from './receipt.entity';
import { Statement } from './statement.entity';
import { Transaction } from './transaction.entity';
import { Workspace } from './workspace.entity';
import { WorkspaceMember } from './workspace-member.entity';

@Entity('tags')
export class Tag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  color: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  /**
   * `habit`: a private tag that marks purchases of a habit (smoking, a bar, a
   * casino) and remembers their payees (habit_payees). Always private: a habit
   * has an owner. `tag`: everything else.
   */
  @Column({ type: 'varchar', length: 16, default: 'tag' })
  kind: 'tag' | 'habit';

  /** A Lucide icon (`lucide:<name>`), for a habit. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  icon: string | null;

  /** A day the tag stands for (a trip, an event), YYYY-MM-DD. */
  @Column({ name: 'tag_date', type: 'date', nullable: true })
  tagDate: string | null;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  /**
   * The member who alone sees this tag; NULL is a tag the workspace shares.
   * Everything that reads tags filters on it (`common/utils/tag-privacy.util.ts`),
   * and a member who leaves takes their private tags with them (CASCADE).
   */
  @ManyToOne(() => WorkspaceMember, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_member_id' })
  ownerMember: Relation<WorkspaceMember | null>;

  @Column({ name: 'owner_member_id', type: 'uuid', nullable: true })
  ownerMemberId: string | null;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @ManyToMany(
    () => Statement,
    statement => statement.tags,
  )
  statements: Relation<Statement[]>;

  @ManyToMany(
    () => Transaction,
    transaction => transaction.tags,
  )
  transactions: Relation<Transaction[]>;

  // By name, not class: importing receipt.entity here would close a cycle
  // (statement → tag → receipt → statement) and leave StatementStage undefined
  // while receipt.entity's column defaults are evaluated.
  @ManyToMany('Receipt', (receipt: Receipt) => receipt.tags)
  receipts: Relation<Receipt[]>;
}
