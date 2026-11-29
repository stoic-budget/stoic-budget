import { findCsvPreset, presetColumnMapping } from '@/modules/parsing/parsers/csv-presets';
import {
  parseCamt053,
  parseMt940,
  parseOfx,
  parseQif,
  sniffStatementFormat,
} from '@/modules/parsing/parsers/statement-formats.util';

const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>USD
<BANKACCTFROM><BANKID>123<ACCTID>987654321<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20260901<DTEND>20260930
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260903120000[-5:EST]<TRNAMT>-42.50<FITID>T1<NAME>COFFEE &amp; CO<MEMO>Latte</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260925<TRNAMT>3000.00<FITID>T2<NAME>ACME PAYROLL</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>1234.56<DTASOF>20260930</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

const QIF = `!Type:Bank
D09/03/2026
T-42.50
PCoffee & Co
MLatte
^
D09/25/2026
T3,000.00
PACME Payroll
^`;

const CAMT = `<?xml version="1.0"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
<BkToCstmrStmt><Stmt>
<Acct><Id><IBAN>DE89370400440532013000</IBAN></Id><Ccy>EUR</Ccy></Acct>
<Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal>
<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">57.50</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal>
<Ntry><Amt Ccy="EUR">42.50</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-09-03</Dt></BookgDt>
<NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Coffee &amp; Co</Nm></Cdtr></RltdPties><RmtInf><Ustrd>Latte</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
</Stmt></BkToCstmrStmt></Document>`;

const MT940 = `:20:STARTUMS
:25:12345678/987654321
:28C:1/1
:60F:C260901EUR100,00
:61:2609030903DR42,50NMSCNONREF//REF1
:86:166?00SEPA-LASTSCHRIFT?20Latte?21Coffee?32Coffee und Co
:61:2609250925CR3000,00NTRFNONREF
:86:Salary ACME
:62F:C260930EUR3057,50
-`;

describe('statement formats', () => {
  it('sniffs each format off its first bytes', () => {
    expect(sniffStatementFormat(OFX)).toBe('ofx');
    expect(sniffStatementFormat(QIF)).toBe('qif');
    expect(sniffStatementFormat(CAMT)).toBe('camt');
    expect(sniffStatementFormat(MT940)).toBe('mt940');
    expect(sniffStatementFormat('date,amount\n2026-01-01,5')).toBeNull();
  });

  it('parses OFX SGML with signed amounts, entities and the ledger balance', () => {
    const parsed = parseOfx(OFX);
    expect(parsed.metadata).toMatchObject({ currency: 'USD', accountNumber: '987654321', balanceEnd: 1234.56 });
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0]).toMatchObject({
      debit: 42.5,
      counterpartyName: 'COFFEE & CO',
      paymentPurpose: 'Latte',
      documentNumber: 'T1',
    });
    expect(parsed.transactions[0].transactionDate.toISOString()).toBe('2026-09-03T12:00:00.000Z');
    expect(parsed.transactions[1]).toMatchObject({ credit: 3000, counterpartyName: 'ACME PAYROLL' });
  });

  it('decodes an entity once: &amp;lt; stays a literal &lt;', () => {
    const parsed = parseOfx(OFX.replace('COFFEE &amp; CO', 'A &amp;lt;B&amp;gt; &#38; C'));
    expect(parsed.transactions[0].counterpartyName).toBe('A &lt;B&gt; & C');
  });

  it('parses QIF, picking the date order that makes every date valid', () => {
    const parsed = parseQif(QIF);
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0].transactionDate.toISOString().slice(0, 10)).toBe('2026-09-03');
    expect(parsed.transactions[0]).toMatchObject({ debit: 42.5, counterpartyName: 'Coffee & Co', paymentPurpose: 'Latte' });
    expect(parsed.transactions[1]).toMatchObject({ credit: 3000 });

    const dmy = parseQif('!Type:Bank\nD25/09/2026\nT10\nPShop\n^');
    expect(dmy.transactions[0].transactionDate.toISOString().slice(0, 10)).toBe('2026-09-25');
  });

  it('parses camt.053 entries with parties, remittance and balances', () => {
    const parsed = parseCamt053(CAMT);
    expect(parsed.metadata).toMatchObject({
      accountNumber: 'DE89370400440532013000',
      currency: 'EUR',
      balanceStart: 100,
      balanceEnd: 57.5,
    });
    expect(parsed.transactions).toEqual([
      expect.objectContaining({ debit: 42.5, counterpartyName: 'Coffee & Co', paymentPurpose: 'Latte' }),
    ]);
    expect(parsed.transactions[0].transactionDate.toISOString().slice(0, 10)).toBe('2026-09-03');
  });

  it('parses MT940 :61:/:86: pairs, structured German details and balances', () => {
    const parsed = parseMt940(MT940);
    expect(parsed.metadata).toMatchObject({ accountNumber: '12345678', currency: 'EUR', balanceStart: 100, balanceEnd: 3057.5 });
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0]).toMatchObject({ debit: 42.5, counterpartyName: 'Coffee und Co', paymentPurpose: 'Latte Coffee' });
    expect(parsed.transactions[0].transactionDate.toISOString().slice(0, 10)).toBe('2026-09-03');
    expect(parsed.transactions[1]).toMatchObject({ credit: 3000, paymentPurpose: 'Salary ACME' });
  });
});

describe('statement formats with several statements in one file', () => {
  it('keeps each OFX account apart, with its own number and currency', () => {
    const stmt = (currency: string, account: string, amount: string, balance: string) => `<STMTTRNRS><STMTRS>
<CURDEF>${currency}
<BANKACCTFROM><BANKID>123<ACCTID>${account}<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20260901<DTEND>20260930
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260903<TRNAMT>${amount}<FITID>${account}-1<NAME>ACME STORE</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>${balance}<DTASOF>20260930</LEDGERBAL>
</STMTRS></STMTTRNRS>`;
    const text = `OFXHEADER:100
<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>Example Bank</FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1>${stmt('USD', '111', '-10.00', '90.00')}${stmt('EUR', '222', '-20.00', '80.00')}</BANKMSGSRSV1></OFX>`;
    const parsed = parseOfx(text);
    expect(parsed.metadata).toMatchObject({ accountNumber: '111', currency: 'USD', balanceEnd: 90, institution: 'Example Bank' });
    expect(parsed.transactions).toMatchObject([{ debit: 10, currency: 'USD' }]);
    expect(parsed.otherAccounts).toHaveLength(1);
    expect(parsed.otherAccounts?.[0].metadata).toMatchObject({ accountNumber: '222', currency: 'EUR', balanceEnd: 80 });
    expect(parsed.otherAccounts?.[0].transactions).toMatchObject([{ debit: 20, currency: 'EUR' }]);
  });

  it('joins MT940 messages of one account: first opening, last closing balance', () => {
    const message = (open: string, close: string, row: string) => `:20:STARTUMS
:25:12345678/987654321
:28C:1/1
:60F:${open}
:61:${row}
:86:ACME Store
:62F:${close}
-`;
    const text = `${message('C260302EUR1000,00', 'C260302EUR900,00', '2603020302DR100,00NMSCNONREF')}
${message('C260303EUR900,00', 'C260303EUR650,00', '2603030303DR250,00NMSCNONREF')}`;
    const parsed = parseMt940(text);
    expect(parsed.metadata).toMatchObject({ accountNumber: '12345678', balanceStart: 1000, balanceEnd: 650 });
    expect(parsed.transactions.map(t => t.debit)).toEqual([100, 250]);
  });

  it('keeps MT940 messages of another account apart', () => {
    const message = (account: string, row: string, close: string) => `{1:F01EXAMPLEXXXXX0000000000}{4:
:20:STARTUMS
:25:${account}
:28C:1/1
:60F:C260302EUR1000,00
:61:${row}
:86:ACME Store
:62F:${close}
-}`;
    const parsed = parseMt940(
      message('12345678', '2603020302DR100,00NMSCNONREF', 'C260302EUR900,00') +
        message('87654321', '2603020302DR40,00NMSCNONREF', 'C260302EUR960,00'),
    );
    expect(parsed.metadata).toMatchObject({ accountNumber: '12345678', balanceEnd: 900 });
    expect(parsed.transactions.map(t => t.debit)).toEqual([100]);
    expect(parsed.otherAccounts?.[0].metadata).toMatchObject({ accountNumber: '87654321', balanceEnd: 960 });
    expect(parsed.otherAccounts?.[0].transactions.map(t => t.debit)).toEqual([40]);
  });
});

describe('CSV presets', () => {
  it('recognises a bank by its header row and maps its columns exactly', () => {
    const headers = ['Type', 'Product', 'Started Date', 'Completed Date', 'Description', 'Amount', 'Fee', 'Currency', 'State', 'Balance'];
    const preset = findCsvPreset(headers);
    expect(preset?.name).toBe('Revolut');
    expect(presetColumnMapping(preset!, headers)).toEqual({ purpose: 0, date: 3, counterparty: 4, amount: 5, currency: 7 });
  });

  it('leaves unknown layouts to the header guesser', () => {
    expect(findCsvPreset(['Дата', 'Сумма', 'Назначение'])).toBeNull();
  });

  it('knows Capital One splits debit and credit', () => {
    const preset = findCsvPreset(['Transaction Date', 'Posted Date', 'Card No.', 'Description', 'Category', 'Debit', 'Credit']);
    expect(preset?.name).toBe('Capital One');
  });
});
