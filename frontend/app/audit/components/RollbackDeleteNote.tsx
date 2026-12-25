'use client';

import { useIntlayer } from '@/app/i18n';
import type { AuditEvent } from '@/lib/api/audit';

/**
 * What a rollback of a deleted transaction brings back and what it cannot:
 * the row returns from its snapshot, while what was deleted with it does not.
 * Nothing for any other entry.
 */
export function RollbackDeleteNote({
  event,
}: {
  event: Pick<AuditEvent, 'action' | 'entityType'>;
}): React.JSX.Element | null {
  const t = useIntlayer('auditUi');
  if (event.action !== 'delete' || event.entityType !== 'transaction') return null;
  return (
    <p
      data-testid="rollback-delete-note"
      style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}
    >
      {t.rollbackDeleteKeeps}
    </p>
  );
}
