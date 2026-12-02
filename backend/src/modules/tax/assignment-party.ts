import type { EntityManager } from 'typeorm';
import { payeeKeyOf } from '../../common/utils/payee-key.util';
import type { Transaction } from '../../entities/transaction.entity';
import { findPayeeId } from '../payees/payee-resolution';
import { truncatedTwinId } from '../payees/payee-truncation';
import type { AssignmentInput } from './tax-assignment.service';

/**
 * Who a new row is with, for `resolve`: the supplier's country and VAT id set
 * once on the payee decide reverse charge on every row from it (#667), so
 * every path that creates a row passes these.
 */
export function partyOf(
  row: Partial<
    Pick<
      Transaction,
      | 'payeeId'
      | 'counterpartyName'
      | 'paymentPurpose'
      | 'counterpartyCountry'
      | 'counterpartyVatId'
    >
  >,
): Pick<
  AssignmentInput,
  'payeeId' | 'counterpartyName' | 'paymentPurpose' | 'counterpartyCountry' | 'counterpartyVatId'
> {
  return {
    payeeId: row.payeeId ?? null,
    counterpartyName: row.counterpartyName ?? null,
    paymentPurpose: row.paymentPurpose ?? null,
    counterpartyCountry: row.counterpartyCountry ?? null,
    counterpartyVatId: row.counterpartyVatId ?? null,
  };
}

/**
 * The payee a descriptor names, as the payee linking on insert would find it:
 * the exact alias, else the full name a bank cut short ("ACME SOFTWA" for
 * ACME Software). Read only; the linking writes the alias.
 */
export async function payeeOfKey(
  manager: EntityManager,
  workspaceId: string,
  key: string,
): Promise<string | null> {
  return (
    (await findPayeeId(manager, workspaceId, key)) ??
    (await truncatedTwinId(manager, workspaceId, key))
  );
}

/**
 * The other party's country and VAT id: the row's own when it has them,
 * otherwise the payee's. Taken as a pair from one source, so a country from
 * the row is never combined with a VAT id from somewhere else.
 */
export async function counterpartyOf(
  manager: EntityManager,
  input: AssignmentInput,
): Promise<{ country: string | null; vatId: string | null }> {
  if (input.counterpartyCountry || input.counterpartyVatId) {
    return {
      country: input.counterpartyCountry ?? null,
      vatId: input.counterpartyVatId ?? null,
    };
  }

  let payeeId = input.payeeId ?? null;
  if (!payeeId) {
    const key = payeeKeyOf(input);
    payeeId = key ? await payeeOfKey(manager, input.workspaceId, key) : null;
  }
  if (!payeeId) {
    return { country: null, vatId: null };
  }

  const [payee] = await manager.query(
    'SELECT country_code, vat_id, vat_id_status FROM payees WHERE id = $1 AND workspace_id = $2',
    [payeeId, input.workspaceId],
  );
  // A number VIES called invalid is no VAT registration; an unchecked one is taken as given.
  const vatId = payee?.vat_id_status === 'invalid' ? null : (payee?.vat_id ?? null);
  return { country: payee?.country_code ?? null, vatId };
}
