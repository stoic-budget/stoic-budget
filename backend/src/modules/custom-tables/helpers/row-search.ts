import { CustomTableColumnType } from '../../../entities/custom-table-column.entity';
import { escapeLikePattern } from '../../transactions/transaction-list-filters';

/** A jsonb column as an object, or an empty one: `jsonb_each` refuses anything else. */
const asObject = (expr: string) =>
  `(CASE WHEN jsonb_typeof(${expr}) = 'object' THEN ${expr} ELSE '{}'::jsonb END)`;

/**
 * A row's cells hold `text`, as the grid shows them: the values and formula results of the
 * table's current `columns`. The JSON as a whole would also match its column keys
 * (`col_3f5a…`), so a search for "c", "5" or "col" found every row; a deleted column's kept
 * values and a relation's row id are not what the grid shows either. A multi-select is read
 * option by option, so its brackets and quotes match nothing. `text` is matched literally:
 * `%` and `_` are no wildcards.
 */
export function rowTextMatch(
  alias: string,
  param: string,
  text: string,
  columns: ReadonlyMap<string, CustomTableColumnType>,
): { sql: string; params: Record<string, string | string[]> } {
  const keys = [...columns]
    .filter(([, type]) => type !== CustomTableColumnType.RELATION)
    .map(([key]) => key);
  return {
    sql: `EXISTS (
      SELECT 1
      FROM jsonb_each(${asObject(`${alias}.data`)} || ${asObject(`${alias}.computed`)}) AS cell
      CROSS JOIN LATERAL jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(cell.value) = 'array' THEN cell.value
          ELSE jsonb_build_array(cell.value) END
      ) AS part(value)
      WHERE cell.key = ANY(:${param}_keys) AND part.value ILIKE :${param}
    )`,
    params: { [param]: `%${escapeLikePattern(text)}%`, [`${param}_keys`]: keys },
  };
}
