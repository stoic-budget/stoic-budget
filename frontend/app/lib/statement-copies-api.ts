import apiClient from '@/app/lib/api';
import { checkContract } from '@/app/lib/query-fn-schema';

/**
 * How many rows elsewhere copy rows of these statements, and would count in
 * their place while the statements are in the trash. A statement whose count
 * cannot be read counts as none: the question must not stop the move.
 */
export async function copiesElsewhere(statementIds: string[]): Promise<number> {
  const answers = await Promise.allSettled(
    statementIds.map(async id => {
      const url = `/statements/${id}/copies`;
      const response = await apiClient.get(url);
      return (await checkContract('StatementCopies', response.data, url)).copies;
    }),
  );
  return answers.reduce(
    (sum, answer) => sum + (answer.status === 'fulfilled' ? answer.value : 0),
    0,
  );
}
