import type { WalletType } from '../../../../entities/wallet.entity';
import { normalizeCurrencyCode } from '../../helpers/import-values';
import { parseAppAmount } from '../app-amounts';
import { cellOf, type DetectedFormat } from '../app-formats';
import { type AppProblem, type AppTxn, appTxn } from '../app-model';

/**
 * Firefly III's transaction export, read from its source
 * (`app/Support/Export/ExportDataGenerator.php`, `exportTransactions`): one row
 * per journal with user_id, group_id, journal_id, created_at, updated_at,
 * group_title, type, currency_code, amount, foreign_currency_code,
 * foreign_amount, …, description, date, source_name, source_iban, source_type,
 * destination_name, destination_iban, destination_type, reconciled, category,
 * budget, bill, tags, notes and the meta fields.
 *
 * `type` is one of `Withdrawal`, `Deposit`, `Transfer`, `Opening balance`,
 * `Reconciliation` (app/Enums/TransactionTypeEnum.php). Amounts are rounded
 * with a decimal point, negative for a withdrawal and positive otherwise, and
 * an opening balance is negative when its source is an asset. `date` is an
 * ATOM timestamp. A transfer is one row naming both accounts; journals sharing
 * a group_id are the parts of one split.
 */
const OWN_TYPES: Record<string, WalletType> = {
  'asset account': 'checking',
  'default account': 'checking',
  loan: 'loan',
  debt: 'loan',
  mortgage: 'loan',
  'credit card': 'credit_card',
};

const isOwn = (type: string) => type.toLowerCase() in OWN_TYPES;

/**
 * Each account's currency, from the rows whose currency is plainly that
 * account's: a withdrawal's or a transfer's source, and the destination of a
 * deposit from outside (TransactionJournalFactory, getCurrencyByAccount).
 */
function accountCurrencies(rows: string[][], cell: (row: string[], name: string) => string) {
  const currencies = new Map<string, string>();
  const note = (name: string, code: string | null) => {
    if (name && code && !currencies.has(name)) {
      currencies.set(name, code);
    }
  };
  for (const row of rows) {
    const type = cell(row, 'type').toLowerCase();
    const code = normalizeCurrencyCode(cell(row, 'currency_code'));
    if (type === 'withdrawal' || type === 'transfer') {
      note(cell(row, 'source_name'), code);
    } else if (type === 'deposit' && !isOwn(cell(row, 'source_type'))) {
      note(cell(row, 'destination_name'), code);
    }
  }
  return currencies;
}

export function parseFirefly(
  fileName: string,
  format: DetectedFormat,
  rows: string[][],
): { txns: AppTxn[]; problems: AppProblem[] } {
  const cell = (row: string[], name: string) => cellOf(row, format.columns, name);
  const journalsPerGroup = new Map<string, number>();
  for (const row of rows) {
    const group = cell(row, 'group_id');
    journalsPerGroup.set(group, (journalsPerGroup.get(group) ?? 0) + 1);
  }
  const currencies = accountCurrencies(rows, cell);
  const txns: AppTxn[] = [];
  const problems: AppProblem[] = [];

  rows.forEach((row, index) => {
    const line = index + 2;
    const type = cell(row, 'type').toLowerCase();
    const date = /^(\d{4}-\d{2}-\d{2})/.exec(cell(row, 'date'))?.[1] ?? null;
    const value = parseAppAmount(cell(row, 'amount'), '.');
    const size = Math.abs(value ?? 0);
    const source = { name: cell(row, 'source_name'), type: cell(row, 'source_type') };
    const target = { name: cell(row, 'destination_name'), type: cell(row, 'destination_type') };
    if (!date) {
      problems.push({ fileName, row: line, reason: 'date' });
      return;
    }
    if (!size) {
      problems.push({ fileName, row: line, reason: 'amount' });
      return;
    }
    // Paying a loan off is a Withdrawal into it and borrowing a Deposit out of it
    // (Firefly's account_to_transaction): between two own accounts, a transfer.
    const transfer =
      type === 'transfer' ||
      ((type === 'withdrawal' || type === 'deposit') && isOwn(source.type) && isOwn(target.type));
    // The side that is one of the user's own accounts, and what moved on it.
    let side: { name: string; type: string; amount: number; payee: string } | null = null;
    if (type === 'withdrawal' || transfer) {
      side = { ...source, amount: -size, payee: target.name };
    } else if (type === 'deposit') {
      side = { ...target, amount: size, payee: source.name };
    } else if (type === 'opening balance' || type === 'reconciliation') {
      side = isOwn(source.type)
        ? { ...source, amount: -size, payee: target.name }
        : { ...target, amount: size, payee: source.name };
    }
    if (!(side?.name && isOwn(side.type))) {
      problems.push({ fileName, row: line, reason: side ? 'account' : 'type' });
      return;
    }
    const groupId = cell(row, 'group_id');
    const description = cell(row, 'description');
    const moved = transfer
      ? transferLegs(row, cell, type, size, currencies)
      : { left: null, arrived: null };
    const currency = moved.left?.currency ?? normalizeCurrencyCode(cell(row, 'currency_code'));
    txns.push(
      appTxn({
        fileName,
        row: line,
        account: side.name,
        date,
        amount: moved.left ? -moved.left.amount : side.amount,
        // Firefly's description is what the row is called; the counter account is a fallback.
        payee: transfer ? side.payee : description || side.payee,
        memo: cell(row, 'notes'),
        category: transfer ? null : cell(row, 'category') || null,
        transferTo: transfer ? target.name : null,
        arrived: moved.arrived,
        // Before #1731 a loan payment or payout was an ordinary row of its own side.
        former:
          transfer && type !== 'transfer'
            ? formerOf(type, source, target, size, description)
            : null,
        splitKey:
          !transfer && (journalsPerGroup.get(groupId) ?? 0) > 1 ? `${fileName}#g${groupId}` : null,
        opening: type === 'opening balance',
        currency,
        accountType: OWN_TYPES[side.type.toLowerCase()] ?? null,
      }),
    );
  });
  return { txns, problems };
}

type Moved = { amount: number; currency: string | null };

/**
 * What left the source and what reached the destination of a transfer row,
 * each in its own account's currency. The amount is the source's and the
 * foreign amount the destination's, but a deposit out of a loan was kept in
 * the destination's currency before Firefly 6.2.13 (its #10265): the
 * accounts' own rows tell which.
 */
function transferLegs(
  row: string[],
  cell: (row: string[], name: string) => string,
  type: string,
  size: number,
  currencies: Map<string, string>,
): { left: Moved; arrived: Moved } {
  const main = { amount: size, currency: normalizeCurrencyCode(cell(row, 'currency_code')) };
  const amount = Math.abs(parseAppAmount(cell(row, 'foreign_amount'), '.') ?? 0);
  const currency = normalizeCurrencyCode(cell(row, 'foreign_currency_code'));
  if (!(amount && currency)) {
    return { left: main, arrived: main };
  }
  const foreign = { amount, currency };
  const [source, target] = [cell(row, 'source_name'), cell(row, 'destination_name')];
  const kept = (name: string, code: string | null) => currencies.get(name) === code;
  const inTarget =
    type === 'deposit' &&
    currency !== main.currency &&
    !kept(source, main.currency) &&
    (kept(target, main.currency) || kept(source, currency));
  return inTarget ? { left: foreign, arrived: main } : { left: main, arrived: foreign };
}

/** The ordinary row a loan payment or payout was read as before #1731: one of its own side. */
function formerOf(
  type: string,
  source: { name: string },
  target: { name: string },
  size: number,
  description: string,
): AppTxn['former'] {
  return type === 'withdrawal'
    ? { account: source.name, amount: -size, payee: description || target.name }
    : { account: target.name, amount: size, payee: description || source.name };
}

/** The wallet type of a transfer's receiving account, by the row's destination type. */
export function fireflyAccountTypes(
  format: DetectedFormat,
  rows: string[][],
): Map<string, WalletType> {
  const types = new Map<string, WalletType>();
  for (const row of rows) {
    for (const prefix of ['source', 'destination']) {
      const name = cellOf(row, format.columns, `${prefix}_name`);
      const type = OWN_TYPES[cellOf(row, format.columns, `${prefix}_type`).toLowerCase()];
      if (name && type && !types.has(name)) {
        types.set(name, type);
      }
    }
  }
  return types;
}
