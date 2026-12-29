import { useLocale } from '@/app/i18n';
import { type ManualExpenseDraft, typedAmountLabel } from '@/app/lib/statement-expense-drawer';

/** The typed amount as the app writes money in its language: "€1,234.56", "1.234,56 €". */
export function useTypedAmountLabel(
  draft: Pick<ManualExpenseDraft, 'amount' | 'currency'>,
): string {
  const { locale } = useLocale();
  return typedAmountLabel(draft.amount, draft.currency, locale);
}
