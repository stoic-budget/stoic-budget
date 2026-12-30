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
  // Last, so a heading another key also names keeps that key ("Списание с баланса"); a
  // heading that names a change or an amount ("Изменение баланса") is the row's money.
  {
    key: 'balance',
    patterns: [
      /^(?!.*(?:изменени|сумм|amount|change)).*(?:\bbalance\b|баланс|остаток|сальдо|қалдық|^saldo|^solde)/i,
    ],
  },
];

/** A heading over money: never the document or КНП column, however its figures look. */
export const MONEY_HEADING =
  /сумм|amount|betrag|montant|importe|paid (?:in|out)|withdraw|deposit|списан|поступ|расход|приход/i;

/**
 * A cell that is an amount and nothing else: "50000.00", "(50000.00)", "20000,00 ₸",
 * "12000.5 KZT", "100.00-", "300.00 CR". Not a document number, though five digits in a
 * row are; a text ending in a figure ("Счет 123456 от 05.11") is no such cell.
 */
export const AMOUNT_CELL =
  /^[-+(]?\s*\d[\d\s]*[.,]\d{1,2}\)?\s*(?:[A-Z]{3}|[₸€$£₽]|тг\.?)?\s*(?:-|CR|DR)?$/i;
