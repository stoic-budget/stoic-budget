'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { workspaceProfileOf } from '@/app/components/navigation/helpers/navigation-config';
import { useWorkspace } from '@/app/contexts/WorkspaceContext';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { BUSINESS_ONLY_CATEGORY_KEYS } from '@/app/lib/contracts/reference/business-only-categories';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import type { Category } from '../category-labels';

/**
 * The business-only system categories a home workspace has switched off, and
 * the one action that turns them on. Empty (no note) in any other workspace.
 */
export function useBusinessCategoriesNote(categories: Category[]) {
  const t = useIntlayer('businessCategoriesNote');
  const { currentWorkspace } = useWorkspace();
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const off =
    workspaceProfileOf(currentWorkspace) === 'home'
      ? categories.filter(
          category =>
            category.isEnabled === false &&
            category.isSystem &&
            BUSINESS_ONLY_CATEGORY_KEYS.includes(category.systemKey ?? ''),
        )
      : [];

  const turnOn = async (): Promise<void> => {
    setBusy(true);
    const ids = new Set(off.map(category => category.id));
    await Promise.all(
      off.map(category =>
        apiClient.put(`/categories/${category.id}`, {
          isEnabled: true,
        } satisfies ContractInput<'UpdateCategoryBody'>),
      ),
    )
      .then(() =>
        queryClient.setQueryData<Category[]>(queryKeys.categories(workspaceId), previous =>
          (previous ?? []).map(item => (ids.has(item.id) ? { ...item, isEnabled: true } : item)),
        ),
      )
      .catch(() => toast.error(t.failed.value))
      .finally(() => setBusy(false));
  };

  return { show: off.length > 0, busy, turnOn };
}
