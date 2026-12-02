import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { Payee } from './payee.entity';
import type { Tag } from './tag.entity';
import { Workspace } from './workspace.entity';

/**
 * A payee whose rows carry a habit on their own. Learned when the habit's
 * owner marks one of the payee's rows with it; from then on the payee's past
 * rows and every new one get the habit, until the owner says "not this
 * payee". Private with its habit: only the habit's owner reads or changes it.
 */
@Entity('habit_payees')
@Unique('UQ_habit_payees_tag_payee', ['tagId', 'payeeId'])
@Index('IDX_habit_payees_workspace_payee', ['workspaceId', 'payeeId'])
export class HabitPayee {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  // By name, not class: importing tag.entity here would load it before its
  // own cycle (statement → tag → receipt) is ready, as tag.entity explains.
  @ManyToOne('Tag', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tag_id' })
  tag: Relation<Tag>;

  @Column({ name: 'tag_id', type: 'uuid' })
  tagId: string;

  @ManyToOne(() => Payee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'payee_id' })
  payee: Relation<Payee>;

  @Column({ name: 'payee_id', type: 'uuid' })
  payeeId: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
