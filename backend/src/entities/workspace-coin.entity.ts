import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { Workspace } from './workspace.entity';

/**
 * Which coin a ticker means in one workspace, for the coins outside the built-in
 * list (`crypto.constants.ts`): picked by the user, or saved from the one
 * unambiguous match in the price source's top 250. Only exchange files and manual
 * holdings read it; a token on a chain is still known by its contract alone.
 */
@Entity('workspace_coins')
@Index('UQ_workspace_coins_workspace_ticker', ['workspaceId', 'ticker'], { unique: true })
export class WorkspaceCoin {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Workspace, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id' })
  workspace: Relation<Workspace>;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId: string;

  /** Upper case, as the rows and balances carry it. */
  @Column({ type: 'varchar', length: 20 })
  ticker: string;

  @Column({ name: 'coingecko_id', type: 'varchar', length: 100 })
  coingeckoId: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
