'use client';

import { Box, Button } from '@mui/material';
import NextLink from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Breadcrumbs } from '@/app/components/ui/breadcrumbs';
import { LoadError } from '@/app/components/ui/load-error';
import { useWorkspacePermission } from '@/app/hooks/useWorkspacePermission';
import { useIntlayer } from '@/app/i18n';
import type { CategorizationRuleTestResult } from '@/app/lib/contracts';
import { RuleEditorForm } from './RuleEditorForm';
import { RuleMatchesTable } from './RuleMatchesTable';
import { seedFromParams, seedOf } from './rule-seed';
import { describeConditions, fill } from './rule-text';
import { conditionRefs, type RuleDraftBody, type RuleSeed } from './types';
import { useRuleApply } from './useRuleApply';
import { useRuleNames } from './useRuleNames';
import { completeConditions, useRule, useRulePreview, useSaveRule } from './useRules';

/**
 * How many existing rows applying the rule would file or tag: every match when
 * it adds tags or leaves rows out of budgets, else the matches nobody filed by
 * hand when it sets a category. Telling people is never applied to old rows.
 */
function rowsToApply(
  result: RuleSeed['result'],
  preview: CategorizationRuleTestResult | undefined,
) {
  if (!preview) {
    return 0;
  }
  if (result.tagIds?.length || result.excludeFromBudgets) {
    return preview.matchedTransactions;
  }
  return result.categoryId ? preview.overridable : 0;
}

/**
 * A rule on a page of its own: what it matches and sets on the left, the rows
 * it would match today beside it. `id` is `new` for a rule not saved yet,
 * which may start from `?payee=…&categoryId=…` (a row or a suggestion).
 */
export function RuleEditorView({ id }: { id: string }) {
  const isNew = id === 'new';
  const t = useIntlayer('categorizationRules');
  const router = useRouter();
  const params = useSearchParams();
  const canEdit = useWorkspacePermission('category.edit');
  // Applying files existing rows: the API also asks for transaction.edit.
  const canApply = useWorkspacePermission('transaction.edit') && canEdit;
  const saved = useRule(isNew ? null : id);
  const save = useSaveRule();
  const [edited, setEdited] = useState<RuleSeed | null>(null);

  // The form holds the user's edits; until the first one it shows the rule as loaded.
  const loaded = isNew
    ? seedFromParams(new URLSearchParams(params.toString()))
    : saved.data && seedOf(saved.data);
  const draft = edited ?? loaded ?? null;
  // The payees its conditions ask about, so the default name reads them by name.
  const targets = useRuleNames(conditionRefs(draft?.conditions ?? [], 'payee'));
  const { words, names } = targets;
  const applying = useRuleApply(names.wallet);
  const preview = useRulePreview(
    draft?.conditions ?? [],
    isNew ? null : id,
    draft?.result.walletId ?? null,
    draft?.matchMode,
    draft?.result.categoryId ?? null,
  );

  if (!isNew && saved.isError) {
    return (
      <Box component="main" sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)' }}>
        <LoadError>{t.editor.notFound}</LoadError>
      </Box>
    );
  }

  const conditions = completeConditions(draft?.conditions ?? []);
  const result = draft?.result ?? {};
  const hasAction =
    Boolean(result.categoryId) ||
    Boolean(result.walletId) ||
    result.ownerMemberId !== undefined ||
    Boolean(result.tagIds?.length) ||
    Boolean(result.comment?.trim() || result.payeeId || result.payeeName) ||
    Boolean(result.excludeFromBudgets) ||
    result.notify !== undefined;
  const problem =
    conditions.length === 0 ? t.dialog.needsCondition : hasAction ? null : t.dialog.needsAction;

  const handleSave = async () => {
    if (!draft || problem || save.isPending || !canEdit) {
      return;
    }
    const body: RuleDraftBody = {
      name: draft.name.trim() || describeConditions(conditions, words, names, draft.matchMode),
      conditions,
      matchMode: draft.matchMode,
      result: draft.result,
    };
    // Read before leaving the page: the preview is of what is being saved.
    const pending = rowsToApply(draft.result, preview.data);
    const moving = draft.result.walletId ? (preview.data?.movable ?? 0) : 0;
    const tags = Boolean(draft.result.tagIds?.length || draft.result.excludeFromBudgets);
    const rule = await save.mutateAsync({ id: draft.id, body }).catch(() => null);
    if (!rule) {
      toast.error(t.toast.saveFailed.value);
      return;
    }
    toast.success(t.toast.saved.value);
    router.push('/rules');
    if (!canApply) return;
    if (moving > 0) {
      applying.offer(rule, applying.moveQuestion(rule, moving));
    } else if (pending > 0) {
      applying.offer(
        rule,
        fill((tags ? t.toast.applyOfferAll : t.toast.applyOffer).value, { count: pending }),
      );
    }
  };

  const title = isNew ? t.dialog.createTitle : (draft?.name ?? t.dialog.editTitle);

  return (
    <Box
      component="main"
      sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)', pb: 3, width: '100%' }}
    >
      <Breadcrumbs parent="/rules" current={title} className="seneca-rule-editor__crumbs" />
      <h1 className="seneca-rule-editor__title">{title}</h1>

      {draft && (
        <div className="seneca-rule-editor">
          <div className="seneca-rule-editor__form">
            <RuleEditorForm
              draft={draft}
              onChange={update => setEdited(current => update(current ?? draft))}
              targets={targets}
              onSubmit={() => void handleSave()}
            />
            <div className="seneca-rule-editor__actions">
              <Button
                component={NextLink}
                href="/rules"
                variant="text"
                sx={{ color: 'var(--text-muted)', fontWeight: 500 }}
              >
                {t.dialog.cancel}
              </Button>
              <Button
                type="button"
                variant={problem ? 'outlined' : 'contained'}
                onClick={() => void handleSave()}
                disabled={Boolean(problem) || save.isPending || !canEdit}
              >
                {t.dialog.save}
              </Button>
            </div>
          </div>
          <RuleMatchesTable
            problem={problem && conditions.length === 0 ? problem : null}
            preview={conditions.length > 0 ? preview.data : undefined}
            setsCategory={Boolean(result.categoryId)}
            notifies={result.notify !== undefined}
            categoryName={names.category}
          />
        </div>
      )}
    </Box>
  );
}
