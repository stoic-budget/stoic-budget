import type { Statement } from '../../../entities/statement.entity';

/**
 * What a statement's parsing details hold from before and stays through a
 * fresh read: the person's choices, not the reading's findings.
 */
export function keptAnswers(
  details: Statement['parsingDetails'],
): Pick<
  NonNullable<Statement['parsingDetails']>,
  'manualCategorySelectionRequired' | 'decimalMark' | 'uploadBranchId'
> {
  return {
    ...(details?.manualCategorySelectionRequired === true && {
      manualCategorySelectionRequired: true,
    }),
    decimalMark: details?.decimalMark,
    ...(details?.uploadBranchId && { uploadBranchId: details.uploadBranchId }),
  };
}
