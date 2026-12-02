import apiClient from '@/app/lib/api';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';

/**
 * How many rows outside these statements copy their rows, and would count in
 * their place while the statements are in the trash. When the count cannot
 * be read it is none: the question must not stop the move.
 */
export async function copiesElsewhere(statementIds: string[]): Promise<number> {
  const [first, ...others] = statementIds;
  if (!first) return 0;
  const url = `/statements/${first}/copies`;
  try {
    const params = (
      others.length > 0 ? { with: others.join(',') } : {}
    ) satisfies ContractInput<'StatementCopiesQuery'>;
    const response = await apiClient.get(url, { params });
    return (await checkContract('StatementCopies', response.data, url)).copies;
  } catch {
    return 0;
  }
}
