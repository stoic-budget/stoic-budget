/** Sent once statements are back from the trash, their rows counting again. */
export const STATEMENTS_RESTORED = 'statement.restored';

export interface StatementsRestoredEvent {
  statementIds: readonly string[];
}
