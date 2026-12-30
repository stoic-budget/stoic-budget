/** The columns a statement table's rows are read by. */
export type TableColumnKey =
  | 'date'
  | 'document'
  | 'counterparty'
  | 'bin'
  | 'account'
  | 'bank'
  | 'debit'
  | 'credit'
  | 'purpose'
  | 'currency'
  | 'knp'
  | 'balance';

/** Each column's heading words, in order: a heading takes the first key it matches. */
export const TABLE_HEADINGS: Array<{ key: TableColumnKey; patterns: RegExp[] }> = [
  { key: 'date', patterns: [/\bdate\b/i, /дата/i, /күні|күн/i, /^buchungs(?:tag|datum)$/i] },
  { key: 'document', patterns: [/документ/i, /номер/i, /\bnumber\b/i, /\bno\.?\b/i] },
  {
    key: 'counterparty',
    patterns: [/контрагент/i, /получател/i, /плательщ/i, /beneficiar/i, /payer/i, /payee/i],
  },
  { key: 'bin', patterns: [/\bбин\b/i, /\biin\b/i, /\bиин\b/i] },
  { key: 'account', patterns: [/сч[её]т/i, /account/i, /iban/i] },
  { key: 'bank', patterns: [/\bбанк/i, /\bbank\b/i, /\bbic\b/i, /бик/i] },
  { key: 'debit', patterns: [/\bdebit\b/i, /дебет/i, /списан/i, /расход|^soll$/i] },
  { key: 'credit', patterns: [/\bcredit\b|кредит|поступ|зачисл|приход(?!н)|доход|^haben$/i] },
  { key: 'purpose', patterns: [/назначени/i, /основани/i, /purpose/i, /description/i, /детал/i] },
  { key: 'currency', patterns: [/валют/i, /currency/i, /\bcurrency\b/i] },
  { key: 'knp', patterns: [/\bкнп\b/i, /\bknp\b/i] },
  // The running balance is money but never the row's amount: named, it is kept out of
  // the debit and credit a table without such headings has guessed from its figures.
  // Last, so a heading another key also names keeps that key ("Списание с баланса").
  {
    key: 'balance',
    patterns: [/\bbalance\b/i, /баланс/i, /остаток/i, /сальдо/i, /қалдық/i, /^saldo/i, /^solde/i],
  },
];
