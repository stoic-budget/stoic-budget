'use client';

import ConfirmModal from '@/app/components/ConfirmModal';
import { GitMerge, Trash2 } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';
import type { DeleteDocumentsPlan } from './hooks/document-delete';
import type { UseStatementSelectionResult } from './hooks/useStatementSelection';

type MergeDuplicatesPlan = UseStatementSelectionResult['mergePlan'];

function MergeDuplicatesSummary({
  plan,
}: {
  plan: MergeDuplicatesPlan | null;
}): React.JSX.Element | null {
  const listText = useIntlayer('statementsListUi');
  if (!plan) {
    return null;
  }
  const trashCount = plan.statementIds.length + plan.receiptIds.length;
  const lines: string[] = [];
  if (plan.receiptIds.length > 0) {
    lines.push(
      listText.mergeReceiptsTrash.value.replace('{count}', String(plan.receiptIds.length)),
    );
  }
  if (plan.statementIds.length > 0) {
    lines.push(
      listText.mergeStatementsTrash.value.replace('{count}', String(plan.statementIds.length)),
    );
  }

  return (
    <div style={{ color: 'var(--text-secondary)', lineHeight: 1.625 }}>
      <p style={{ marginBottom: 12 }}>
        {listText.mergeSummary.value.replace('{count}', String(trashCount))}
      </p>
      <ul style={{ margin: 0, paddingInlineStart: 20 }}>
        {lines.map(line => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/** What the delete does, in plain words: the documents, and the expenses that go with them. */
function DeleteDocumentsSummary({ plan }: { plan: DeleteDocumentsPlan }): React.JSX.Element {
  const text = useIntlayer('statementsSelection');
  const { confirmDelete } = useIntlayer('statementsPage');
  const count = (template: string, value: number) => template.replace('{count}', String(value));
  return (
    <div style={{ color: 'var(--text-secondary)', lineHeight: 1.625 }}>
      <p>{count(text.confirmDelete.value, plan.items.length)}</p>
      {plan.booked > 0 && (
        <p style={{ marginTop: 12 }}>{count(text.deleteExpensesGo.value, plan.booked)}</p>
      )}
      {plan.older > 0 && (
        <p style={{ marginTop: 12 }}>{count(text.deleteOlderExpenses.value, plan.older)}</p>
      )}
      {(plan.copies ?? 0) > 0 && (
        <p style={{ marginTop: 12 }}>{count(text.confirmDeleteCopies.value, plan.copies ?? 0)}</p>
      )}
      <p style={{ marginTop: 12 }}>{confirmDelete.message.value}</p>
    </div>
  );
}

type DialogsView = Pick<
  UseStatementSelectionResult,
  | 'mergePlan'
  | 'mergeRunning'
  | 'confirmMergeSelectedDuplicates'
  | 'cancelMergeSelectedDuplicates'
  | 'deletePlan'
  | 'deleteRunning'
  | 'confirmDeleteSelected'
  | 'cancelDeleteSelected'
>;

/** The confirmations the documents list asks before it removes anything. */
export function DocumentDialogs({
  v,
  mergeLabel,
}: {
  v: DialogsView;
  mergeLabel: string;
}): React.JSX.Element {
  const listText = useIntlayer('statementsListUi');
  const text = useIntlayer('statementsSelection');
  const plan = v.deletePlan;
  const takesExpenses = Boolean(plan && plan.booked + plan.older > 0);
  return (
    <>
      <ConfirmModal
        isOpen={v.mergePlan !== null}
        onClose={v.cancelMergeSelectedDuplicates}
        onConfirm={v.confirmMergeSelectedDuplicates}
        title={mergeLabel}
        message={<MergeDuplicatesSummary plan={v.mergePlan} />}
        confirmText={mergeLabel}
        isLoading={v.mergeRunning}
        manualClose
        icon={<GitMerge size={20} />}
      />
      <ConfirmModal
        isOpen={plan !== null}
        onClose={v.cancelDeleteSelected}
        onConfirm={() => v.confirmDeleteSelected(true)}
        title={listText.delete.value}
        message={plan ? <DeleteDocumentsSummary plan={plan} /> : null}
        confirmText={takesExpenses ? text.deleteWithExpenses.value : listText.delete.value}
        secondaryAction={
          plan && plan.older > 0
            ? { text: text.deleteReceiptsOnly.value, onClick: () => v.confirmDeleteSelected(false) }
            : undefined
        }
        isDestructive
        isLoading={v.deleteRunning}
        manualClose
        icon={<Trash2 size={20} />}
      />
    </>
  );
}
