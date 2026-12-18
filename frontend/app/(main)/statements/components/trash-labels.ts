import { getNestedValue, resolveLabel } from '@/app/lib/side-panel-utils';

/** The trash page's words, read from the `statementsPage` dictionary. */
export function buildTrashLabels(t: unknown) {
  const tx = (path: string[]): string => resolveLabel(getNestedValue(t, path));
  const labels = {
    searchHint: tx(['trash', 'searchHint']),
    apply: tx(['filters', 'apply']),
    selectedCountTemplate: tx(['trash', 'selectedCount']),
    restore: tx(['trash', 'restore']),
    delete: tx(['trash', 'delete']),
    emptyTrash: tx(['trash', 'emptyTrash']),
    emptyTitle: tx(['trash', 'empty', 'title']),
    emptyDescription: tx(['trash', 'empty', 'subtitle']),
    typeHeader: tx(['trash', 'listHeader', 'type']),
    deletedAtHeader: tx(['trash', 'listHeader', 'deletedAt']),
    autoDeleteHeader: tx(['trash', 'listHeader', 'willDeleteAt']),
    nameHeader: tx(['trash', 'listHeader', 'name']),
    actionsHeader: tx(['trash', 'listHeader', 'actions']),
    entityTypeStatement: tx(['trash', 'entityTypes', 'statement']),
    entityTypeTable: tx(['trash', 'entityTypes', 'table']),
    entityTypeWorkspace: tx(['trash', 'entityTypes', 'workspace']),
    selectAll: tx(['trash', 'selectAll']),
    restoreLoading: tx(['trash', 'restoreLoading']),
    restoreFailed: tx(['trash', 'restoreFailed']),
    deleteLoading: tx(['trash', 'deleteLoading']),
    deleteSuccess: tx(['trash', 'deleteSuccess']),
    deleteFailed: tx(['trash', 'deleteFailed']),
    loadError: tx(['trash', 'loadError']),
    confirmDeleteTitle: tx(['trash', 'confirmDeleteTitle']),
    confirmDeleteMessage: tx(['trash', 'confirmDeleteMessage']),
    confirmDelete: tx(['trash', 'confirmDelete']),
    confirmCancel: tx(['trash', 'confirmCancel']),
    confirmEmptyTitle: tx(['trash', 'confirmEmptyTitle']),
    confirmEmptyMessage: tx(['trash', 'confirmEmptyMessage']),
    confirmEmpty: tx(['trash', 'confirmEmpty']),
    irreversibleWarning: tx(['trash', 'irreversibleWarning']),
    paginationShown: tx(['pagination', 'shown']),
    paginationPageOf: tx(['pagination', 'pageOf']),
  };
  return { tx, labels };
}

export type TrashLabels = ReturnType<typeof buildTrashLabels>['labels'];

export const fillTemplate = (template: string, values: Record<string, string | number>): string =>
  Object.entries(values).reduce(
    (acc, [key, value]) => acc.replace(`{${key}}`, String(value)),
    template,
  );
