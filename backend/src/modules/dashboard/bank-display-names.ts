import { BankName } from '../../entities/statement.entity';

/** Bank names are proper nouns and aren't translated per locale. */
export const BANK_DISPLAY_NAMES: Record<BankName, string> = {
  [BankName.KASPI]: 'Kaspi',
  [BankName.BEREKE_NEW]: 'Bereke Bank',
  [BankName.BEREKE_OLD]: 'Bereke Bank',
  [BankName.HAPOALIM]: 'Bank Hapoalim',
  [BankName.ABSA]: 'Absa Bank',
  [BankName.ALLY]: 'Ally Bank',
  [BankName.ANZ]: 'ANZ',
  [BankName.ASSOCIATED]: 'Associated Bank',
  [BankName.ATB]: 'ATB Financial',
  [BankName.AXIS]: 'Axis Bank',
  [BankName.BANCO_DO_BRASIL]: 'Banco do Brasil',
  [BankName.BANK_OF_CHINA]: 'Bank of China (Hong Kong)',
  [BankName.BANK_OF_SCOTLAND]: 'Bank of Scotland',
  [BankName.BARCLAYS]: 'Barclays',
  [BankName.BECU]: 'BECU',
  [BankName.BENDIGO]: 'Bendigo Bank',
  [BankName.BMO]: 'BMO',
  [BankName.BNP_PARIBAS]: 'BNP Paribas',
  [BankName.BOQ]: 'BOQ',
  [BankName.BPI]: 'BPI',
  [BankName.CAPITAL_ONE]: 'Capital One',
  [BankName.CAPITEC]: 'Capitec',
  [BankName.CASH_APP]: 'Cash App',
  [BankName.SCHWAB]: 'Charles Schwab',
  [BankName.CHASE]: 'Chase',
  [BankName.CHIME]: 'Chime',
  [BankName.CIBC]: 'CIBC',
  [BankName.CITI]: 'Citi',
  [BankName.CITIZENS]: 'Citizens',
  [BankName.COAST_CAPITAL]: 'Coast Capital',
  [BankName.COMERICA]: 'Comerica',
  [BankName.COMMBANK]: 'CommBank',
  [BankName.COMMERCE_BANK]: 'Commerce Bank',
  [BankName.COMMERCIAL_BANK]: 'Commercial Bank',
  [BankName.CREDIT_AGRICOLE]: 'Crédit Agricole',
  [BankName.CREDIT_ONE]: 'Credit One',
  [BankName.CSOB]: 'ČSOB',
  [BankName.DCU]: 'DCU',
  [BankName.OTHER]: 'Bank',
  [BankName.BANK_OF_AMERICA]: 'Bank of America',
  [BankName.DESJARDINS]: 'Desjardins',
  [BankName.DEUTSCHE_BANK]: 'Deutsche Bank',
  [BankName.DISCOVER]: 'Discover',
  [BankName.EQ_BANK]: 'EQ Bank',
  [BankName.FIDELITY_BANK]: 'Fidelity Bank',
  [BankName.FIFTH_THIRD]: 'Fifth Third',
  [BankName.FIO]: 'Fio banka',
  [BankName.FIRST_CITIZENS]: 'First Citizens',
  [BankName.FIRST_DIRECT]: 'first direct',
  [BankName.FNB]: 'FNB',
  [BankName.FOUND]: 'Found',
  [BankName.FROST]: 'Frost Bank',
  [BankName.GO2BANK]: 'GO2bank',
  [BankName.GOTYME]: 'GoTyme Bank',
  [BankName.GREAT_SOUTHERN]: 'Great Southern Bank',
  [BankName.GREEN_DOT]: 'Green Dot',
  [BankName.HALIFAX]: 'Halifax',
  [BankName.HANDELSBANKEN]: 'Handelsbanken',
  [BankName.HDFC]: 'HDFC Bank',
  [BankName.HERITAGE]: 'Heritage Bank',
  [BankName.HSA_BANK]: 'HSA Bank',
  [BankName.HSBC]: 'HSBC',
  [BankName.HUNTINGTON]: 'Huntington',
  [BankName.IBC]: 'IBC Bank',
  [BankName.ICICI]: 'ICICI Bank',
  [BankName.IFAST]: 'iFAST Global Bank',
  [BankName.ING]: 'ING',
  [BankName.KBC]: 'KBC',
  [BankName.KEYBANK]: 'KeyBank',
  [BankName.KROO]: 'Kroo',
  [BankName.LAURENTIAN]: 'Laurentian Bank',
  [BankName.LLOYDS]: 'Lloyds Bank',
  [BankName.M_AND_T]: 'M&T Bank',
  [BankName.MBANK]: 'mBank',
  [BankName.MARCUS]: 'Marcus by Goldman Sachs',
  [BankName.MERRICK]: 'Merrick Bank',
  [BankName.METRO_BANK]: 'Metro Bank',
  [BankName.MONZO]: 'Monzo',
  [BankName.N26]: 'N26',
  [BankName.NAB]: 'NAB',
  [BankName.NATIONWIDE]: 'Nationwide',
  [BankName.NATWEST]: 'NatWest',
  [BankName.NAVY_FEDERAL]: 'Navy Federal Credit Union',
  [BankName.NCBA]: 'NCBA Bank',
  [BankName.NETSPEND]: 'Netspend',
  [BankName.OPTUM]: 'Optum Bank',
  [BankName.PAYONEER]: 'Payoneer',
  [BankName.PAYPAL]: 'PayPal',
  [BankName.PNC]: 'PNC Bank',
  [BankName.PROSPERITY]: 'Prosperity Bank',
  [BankName.QNB]: 'QNB',
  [BankName.RAIFFEISEN]: 'Raiffeisen Bank',
  [BankName.RAIFFEISENBANK_CZ]: 'Raiffeisenbank',
  [BankName.RBC]: 'RBC Royal Bank',
  [BankName.REGIONS]: 'Regions Bank',
  [BankName.REVOLUT]: 'Revolut',
  [BankName.RBS]: 'Royal Bank of Scotland',
  [BankName.SANTANDER]: 'Santander UK',
  [BankName.SBI]: 'State Bank of India',
  [BankName.SCOTIABANK]: 'Scotiabank',
  [BankName.SIMPLII]: 'Simplii Financial',
  [BankName.SKRILL]: 'Skrill',
  [BankName.SOCIETE_GENERALE]: 'Société Générale',
  [BankName.SOFI]: 'SoFi',
  [BankName.SOGEXIA]: 'Sogexia',
  [BankName.STANDARD_CHARTERED]: 'Standard Chartered',
  [BankName.STARLING]: 'Starling Bank',
  [BankName.SUNCORP]: 'Suncorp Bank',
  [BankName.SYNCHRONY]: 'Synchrony Bank',
  [BankName.SYNOVUS]: 'Synovus',
  [BankName.TANGERINE]: 'Tangerine',
  [BankName.TD]: 'TD Bank',
  [BankName.CO_OPERATIVE_BANK]: 'The Co-operative Bank',
  [BankName.TRUIST]: 'Truist',
  [BankName.UBS]: 'UBS',
  [BankName.UCO]: 'UCO Bank',
  [BankName.ULSTER]: 'Ulster Bank',
  [BankName.UNICREDIT]: 'UniCredit',
  [BankName.UNICREDIT_CZ]: 'UniCredit Bank CZ',
  [BankName.UNION_BANK_OF_INDIA]: 'Union Bank of India',
  [BankName.USAA]: 'USAA',
  [BankName.US_BANK]: 'U.S. Bank',
  [BankName.VARO]: 'Varo Bank',
  [BankName.VIRGIN_MONEY]: 'Virgin Money',
  [BankName.WALMART_MONEYCARD]: 'Walmart MoneyCard',
  [BankName.WEBSTER]: 'Webster Bank',
  [BankName.WELLS_FARGO]: 'Wells Fargo',
  [BankName.WESTPAC]: 'Westpac',
  [BankName.WISE]: 'Wise',
  [BankName.WOODFOREST]: 'Woodforest National Bank',
  [BankName.ZENITH]: 'Zenith Bank',
};

/** An account number shown by its last four digits only. */
export function maskAccountNumber(accountNumber: string | null): string | null {
  if (!accountNumber) {
    return null;
  }
  // No digits: a placeholder such as "Unknown", not a number to mask.
  const last4 = accountNumber.replace(/\D/g, '').slice(-4);
  return last4 ? `•••• ${last4}` : null;
}

export interface RecentAccountRow {
  /** The row's own account, else its statement's. */
  walletName: string | null;
  bankName: BankName;
  accountNumber: string | null;
}

/** The account a recent row is shown under: its account's name, else the bank and the number's last four. */
export function recentAccountLabel(row: RecentAccountRow): string {
  if (row.walletName) {
    return row.walletName;
  }
  const bankLabel = BANK_DISPLAY_NAMES[row.bankName] ?? BANK_DISPLAY_NAMES[BankName.OTHER];
  const maskedAccount = maskAccountNumber(row.accountNumber);
  return maskedAccount ? `${bankLabel} ${maskedAccount}` : bankLabel;
}
