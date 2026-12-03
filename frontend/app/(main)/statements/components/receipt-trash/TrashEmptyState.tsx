'use client';

import { useTheme } from 'next-themes';
import { EmptyStateIllustration } from '@/app/components/ui/EmptyStateIllustration';
import { tokens } from '@/lib/theme-tokens';
import { useReceiptTrashCount } from './receipt-trash-count';

/**
 * "Trash is empty" for the files list. Nothing while receipts are in the trash:
 * they are listed above it, so the trash is not empty.
 */
export function TrashEmptyState({ title, description }: { title: string; description: string }) {
  const { resolvedTheme } = useTheme();
  const c = resolvedTheme === 'dark' ? tokens.dark.color : tokens.color;
  const receipts = useReceiptTrashCount();
  if (receipts > 0) return null;
  return (
    <div className="seneca-trash-list__empty-state">
      <EmptyStateIllustration name="trash" size="lg" />
      <h3 style={{ fontSize: 18, fontWeight: 500, color: c.ink900 }}>{title}</h3>
      <p style={{ marginTop: 4, color: c.ink500 }}>{description}</p>
    </div>
  );
}
