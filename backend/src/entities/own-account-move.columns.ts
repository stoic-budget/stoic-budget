import { Column } from 'typeorm';

/**
 * The columns of a transaction moved to an own account the app does not track
 * (kept apart so the entity itself stays within its size limit).
 *
 * Neither spending nor income. Always together with `excludedFromBudgets`,
 * which is what every income and spending figure reads; these two say why, so
 * the reports can name the total instead of dropping it silently.
 */
export abstract class OwnAccountMoveColumns {
  @Column({ name: 'moved_to_own_account', type: 'boolean', default: false })
  movedToOwnAccount: boolean;

  /** The untracked account's name, as the person typed it ("Savings at Example Bank"). */
  @Column({ name: 'own_account_name', type: 'varchar', length: 120, nullable: true })
  ownAccountName: string | null;
}
