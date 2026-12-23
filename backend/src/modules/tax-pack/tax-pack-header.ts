/** The columns of transactions.csv in the tax pack. */
export const transactionsHeader = (currency: string): string[] => [
  'Date',
  'Counterparty',
  'Purpose',
  'Category',
  'Type',
  'Amount',
  'Currency',
  `Amount (${currency})`,
  'Exchange rate',
  'Tax relevant',
  'VAT rate',
  'VAT amount',
  'Net amount',
  'Reverse charge',
  'On a filed VAT return',
  'Documents',
];
