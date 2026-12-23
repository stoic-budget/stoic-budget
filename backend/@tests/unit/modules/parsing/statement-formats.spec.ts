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

  it('keeps the day a date-time with a UTC offset names (#1593)', () => {
    const shifted = CAMT.replace(
      '<BookgDt><Dt>2026-09-03</Dt></BookgDt>',
      '<BookgDt><DtTm>2026-09-03T00:30:00+01:00</DtTm></BookgDt>',
    )
      .replace('<Stmt>', '<Stmt><FrToDt><FrDtTm>2026-09-01T00:00:00+02:00</FrDtTm><ToDtTm>2026-09-30T23:59:59-05:00</ToDtTm></FrToDt>');
    const parsed = parseCamt053(shifted);
    expect(parsed.transactions[0].transactionDate.toISOString().slice(0, 10)).toBe('2026-09-03');
    expect(parsed.metadata.dateFrom?.toISOString().slice(0, 10)).toBe('2026-09-01');
    expect(parsed.metadata.dateTo?.toISOString().slice(0, 10)).toBe('2026-09-30');
  });

  it('keeps the day of an evening booking west of UTC, and reads no row from month 13', () => {
    const at = (when: string) =>
      parseCamt053(
        CAMT.replace('<BookgDt><Dt>2026-09-03</Dt></BookgDt>', `<BookgDt><DtTm>${when}</DtTm></BookgDt>`),
      ).transactions;
    expect(at('2026-09-03T23:30:00-05:00')[0].transactionDate.toISOString().slice(0, 10)).toBe(
      '2026-09-03',
    );
    expect(at('2026-13-03T10:00:00+01:00')).toEqual([]);
  });

  it('orders two reports of one day by their times, whatever the file order', () => {
    const report = (from: string, to: string, open: string, close: string) =>
      `<Rpt><FrToDt><FrDtTm>2026-12-02T${from}+01:00</FrDtTm><ToDtTm>2026-12-02T${to}+01:00</ToDtTm></FrToDt>
<Acct><Id><IBAN>DE89370400440532013000</IBAN></Id><Ccy>EUR</Ccy></Acct>
<Bal><Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${open}</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal>
<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${close}</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal></Rpt>`;
    const parsed = parseCamt053(
      `<Document><BkToCstmrAcctRpt>${report('12:00:00', '18:00:00', '90.00', '80.00')}${report('06:00:00', '12:00:00', '100.00', '90.00')}</BkToCstmrAcctRpt></Document>`,
    );
    expect(parsed.metadata).toMatchObject({ balanceStart: 100, balanceEnd: 80 });
  });

  it('takes a PRCD balance, the previous closing one, as the opening balance (#1591)', () => {
    const parsed = parseCamt053(CAMT.replace('<Cd>OPBD</Cd>', '<Cd>PRCD</Cd>'));
    expect(parsed.metadata).toMatchObject({ balanceStart: 100, balanceEnd: 57.5 });
  });

  it('prefers OPBD when a statement gives both opening balances', () => {
    const both = CAMT.replace(
      '<Bal>',
      '<Bal><Tp><CdOrPrtry><Cd>PRCD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">99.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal>\n<Bal>',
    );
    expect(parseCamt053(both).metadata.balanceStart).toBe(100);
  });

  it('parses MT940 :61:/:86: pairs, structured German details and balances', () => {
    const parsed = parseMt940(MT940);
    expect(parsed.metadata).toMatchObject({ accountNumber: '12345678', currency: 'EUR', balanceStart: 100, balanceEnd: 3057.5 });
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0]).toMatchObject({ debit: 42.5, counterpartyName: 'Coffee und Co', paymentPurpose: 'Latte Coffee' });
    expect(parsed.transactions[0].transactionDate.toISOString().slice(0, 10)).toBe('2026-09-03');
    expect(parsed.transactions[1]).toMatchObject({ credit: 3000, paymentPurpose: 'Salary ACME' });
  });

  it('reads a long purpose on into ?60 to ?63, and no further subfield (#1827)', () => {
    const invoices = Array.from({ length: 13 }, (_, index) => `INV-${String(index + 1).padStart(2, '0')}`);
    const lines = ['?20Invoices', ...invoices.slice(0, 9).map((invoice, index) => `?2${index + 1}${invoice}`)];
    const rest = invoices.slice(9).map((invoice, index) => `?6${index}${invoice}`);
    const parsed = parseMt940(`:20:STARTUMS
:25:12345678/987654321
:60F:C260901EUR100,00
:61:2609030903DR42,50NTRFNONREF
:86:116?00SEPA-UEBERWEISUNG${lines.join('')}
?30COBADEFFXXX?31DE89370400440532013000?32ACME Supplies?34000${rest.join('')}?64NOT-PURPOSE
:62F:C260930EUR57,50
-`);
    expect(parsed.transactions[0]).toMatchObject({
      counterpartyName: 'ACME Supplies',
      paymentPurpose: ['Invoices', ...invoices].join(' '),
    });
  });

  it('reads RD (a debit reversed) as money back and RC (a credit reversed) as money out (#1139)', () => {
    const parsed = parseMt940(`:20:STARTUMS
:25:12345678/987654321
:60F:C260901EUR100,00
:61:2609030903RD42,50NMSCNONREF
:86:Refund ACME Store
:61:2609040904RC10,00NMSCNONREF
:86:Returned Member One
:62F:C260930EUR132,50
-`);
    expect(parsed.transactions.map(t => [t.debit, t.credit])).toEqual([
      [undefined, 42.5],
      [10, undefined],
    ]);
  });
  it('reads a row whose transaction type is a numeric bank code, such as N426 (#1589)', () => {
    const parsed = parseMt940(`:20:STATEMENT
:25:NL00ACME0123456789
:60F:C261201EUR1000,00
:61:2612021202D12,50N426NONREF
:86:ACME Store - Wireless Buds
:61:2612031203C200,00N196NONREF
:86:Salary Example BV
:61:2612041204D5,00NMSCNONREF
:86:Bakery One
:62F:C261204EUR1182,50
-`);
    expect(parsed.transactions.map(t => [t.debit, t.credit, t.paymentPurpose])).toEqual([
      [12.5, undefined, 'ACME Store - Wireless Buds'],
      [undefined, 200, 'Salary Example BV'],
      [5, undefined, 'Bakery One'],
    ]);
  });

  it('still skips a :61: whose type starts with a digit: the amount would run into it', () => {
    const parsed = parseMt940(`:20:STATEMENT
:25:NL00ACME0123456789
:60F:C261201EUR1000,00
:61:2612021202D12,504426X
:86:ACME Store
:62F:C261202EUR1000,00
-`);
    expect(parsed.transactions).toEqual([]);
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

  const mt940 = (opts: { account?: string; seq?: string; open: string; close: string; rows?: string[]; info?: string }) =>
    [
      ':20:STARTUMS',
      `:25:${opts.account ?? '12345678/987654321'}`,
      `:28C:${opts.seq ?? '1/1'}`,
      `:60F:${opts.open}`,
      ...(opts.rows ?? []).flatMap(row => [`:61:${row}`, `:86:${opts.info ?? 'ACME Store'}`]),
      `:62F:${opts.close}`,
      '-',
    ].join('\n');

  it('does not date an MT940 statement today for a quiet day without rows', () => {
    const parsed = parseMt940(
      `${mt940({ open: 'C260302EUR1000,00', close: 'C260302EUR900,00', rows: ['2603020302DR100,00NMSCNONREF'] })}
${mt940({ seq: '2/1', open: 'C260303EUR900,00', close: 'C260303EUR900,00' })}`,
    );
    expect(parsed.metadata.dateTo.toISOString().slice(0, 10)).toBe('2026-03-02');
    expect(parsed.metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 900 });
  });

  it('takes the MT940 balances of the oldest and newest message when the file is newest first', () => {
    const parsed = parseMt940(
      `${mt940({ seq: '2/1', open: 'C260303EUR900,00', close: 'C260303EUR650,00', rows: ['2603030303DR250,00NMSCNONREF'] })}
${mt940({ seq: '1/1', open: 'C260302EUR1000,00', close: 'C260302EUR900,00', rows: ['2603020302DR100,00NMSCNONREF'] })}`,
    );
    expect(parsed.metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 650 });
  });

  it('orders MT940 pages of one day by :28C:', () => {
    const parsed = parseMt940(
      `${mt940({ seq: '7/2', open: 'C260302EUR900,00', close: 'C260302EUR650,00', rows: ['2603020302DR250,00NMSCNONREF'] })}
${mt940({ seq: '7/1', open: 'C260302EUR1000,00', close: 'C260302EUR900,00', rows: ['2603020302DR100,00NMSCNONREF'] })}`,
    );
    expect(parsed.metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 650 });
  });

  it('does not cut an MT940 message at a :86: line that starts with :20:', () => {
    const parsed = parseMt940(
      mt940({
        open: 'C260302EUR1000,00',
        close: 'C260302EUR900,00',
        rows: ['2603020302DR100,00NMSCNONREF'],
        info: 'Wireless Buds\n:20:00 Uhr ACME Store',
      }),
    );
    expect(parsed.otherAccounts).toBeUndefined();
    expect(parsed.metadata).toMatchObject({ accountNumber: '12345678', balanceEnd: 900 });
    expect(parsed.transactions).toHaveLength(1);
  });

  it('keeps two MT940 accounts at one bank apart', () => {
    const parsed = parseMt940(
      `${mt940({ account: '12345678/1111', open: 'C260302EUR1000,00', close: 'C260302EUR900,00', rows: ['2603020302DR100,00NMSCNONREF'] })}
${mt940({ account: '12345678/2222', open: 'C260302EUR500,00', close: 'C260302EUR460,00', rows: ['2603020302DR40,00NMSCNONREF'] })}`,
    );
    expect(parsed.metadata).toMatchObject({ accountNumber: '12345678/1111', balanceEnd: 900 });
    expect(parsed.otherAccounts?.[0].metadata).toMatchObject({ accountNumber: '12345678/2222', balanceEnd: 460 });
  });

  it('names a lone MT940 account by its bank code, as before', () => {
    const parsed = parseMt940(
      mt940({ account: '12345678/0123456789', open: 'C260302EUR1000,00', close: 'C260302EUR900,00', rows: ['2603020302DR100,00NMSCNONREF'] }),
    );
    expect(parsed.metadata.accountNumber).toBe('12345678');
  });

  it('cuts MT940 messages the bank does not close with a - line at the next :20:', () => {
    const unclosed = (account: string, row: string, close: string) =>
      mt940({ account, open: 'C260302EUR1000,00', close, rows: [row] }).replace(/\n-$/, '');
    const parsed = parseMt940(
      `${unclosed('11111111/1', '2603020302DR100,00NMSCNONREF', 'C260302EUR900,00')}
${unclosed('22222222/2', '2603020302DR40,00NMSCNONREF', 'C260302EUR960,00')}`,
    );
    expect(parsed.metadata).toMatchObject({ accountNumber: '11111111', balanceEnd: 900 });
    expect(parsed.transactions.map(t => t.debit)).toEqual([100]);
    expect(parsed.otherAccounts?.[0].metadata).toMatchObject({ accountNumber: '22222222', balanceEnd: 960 });
  });

  it('does not cut an MT940 message at a lone - line inside :86: text', () => {
    const parsed = parseMt940(
      mt940({
        open: 'C260302EUR1000,00',
        close: 'C260302EUR900,00',
        rows: ['2603020302DR100,00NMSCNONREF'],
        info: 'Wireless Buds\n-\nACME Store',
      }),
    );
    expect(parsed.otherAccounts).toBeUndefined();
    expect(parsed.metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 900 });
  });

  it('orders OFX statements that start the same day by their end', () => {
    const stmt = (end: string, balance: string) => `<STMTTRNRS><STMTRS><CURDEF>USD
<BANKACCTFROM><ACCTID>111</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20260901<DTEND>${end}
<STMTTRN><DTPOSTED>20260903<TRNAMT>-10.00<FITID>${end}<NAME>ACME STORE</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>${balance}</LEDGERBAL></STMTRS></STMTTRNRS>`;
    const parsed = parseOfx(
      `<OFX><BANKMSGSRSV1>${stmt('20260930', '70.00')}${stmt('20260915', '90.00')}</BANKMSGSRSV1></OFX>`,
    );
    expect(parsed.metadata.balanceEnd).toBe(70);
  });

  it('takes the newest OFX statement\'s balance when the file is newest first', () => {
    const stmt = (start: string, end: string, balance: string) => `<STMTTRNRS><STMTRS><CURDEF>USD
<BANKACCTFROM><ACCTID>111</BANKACCTFROM>
<BANKTRANLIST><DTSTART>${start}<DTEND>${end}
<STMTTRN><DTPOSTED>${start}<TRNAMT>-10.00<FITID>${start}<NAME>ACME STORE</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>${balance}</LEDGERBAL></STMTRS></STMTTRNRS>`;
    const parsed = parseOfx(
      `<OFX><BANKMSGSRSV1>${stmt('20261001', '20261031', '70.00')}${stmt('20260901', '20260930', '90.00')}</BANKMSGSRSV1></OFX>`,
    );
    expect(parsed.metadata.balanceEnd).toBe(70);
    expect(parsed.metadata.dateTo.toISOString().slice(0, 10)).toBe('2026-10-31');
  });

  it('does not date an OFX statement today for a block without a period or rows', () => {
    const parsed = parseOfx(`<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD
<BANKACCTFROM><ACCTID>111</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20260901<DTEND>20260930
<STMTTRN><DTPOSTED>20260903<TRNAMT>-10.00<FITID>T1<NAME>ACME STORE</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS><STMTTRNRS><STMTRS><CURDEF>USD
<BANKACCTFROM><ACCTID>111</BANKACCTFROM>
<BANKTRANLIST></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`);
    expect(parsed.metadata.dateTo.toISOString().slice(0, 10)).toBe('2026-09-30');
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
    expect(presetColumnMapping(preset!, headers)).toEqual({ purpose: 0, date: 3, counterparty: 4, amount: 5, fee: 6, currency: 7 });
  });

  it('leaves unknown layouts to the header guesser', () => {
    expect(findCsvPreset(['Дата', 'Сумма', 'Назначение'])).toBeNull();
  });

  it('knows Capital One splits debit and credit', () => {
    const preset = findCsvPreset(['Transaction Date', 'Posted Date', 'Card No.', 'Description', 'Category', 'Debit', 'Credit']);
    expect(preset?.name).toBe('Capital One');
  });

  it('tells Apple Card and Discover from Chase by the headers only they print', () => {
    const apple = ['Transaction Date', 'Clearing Date', 'Description', 'Merchant', 'Category', 'Type', 'Amount (USD)'];
    expect(findCsvPreset(apple)?.name).toBe('Apple Card');
    expect(presetColumnMapping(findCsvPreset(apple)!, apple)).toEqual({ date: 0, purpose: 2, counterparty: 3, amount: 6 });

    const discover = ['Trans. Date', 'Post Date', 'Description', 'Amount', 'Category'];
    expect(findCsvPreset(discover)?.name).toBe('Discover');
    expect(presetColumnMapping(findCsvPreset(discover)!, discover)).toEqual({ date: 0, counterparty: 2, amount: 3, purpose: 4 });

    expect(findCsvPreset(['Transaction Date', 'Post Date', 'Description', 'Category', 'Type', 'Amount', 'Memo'])?.name).toBe('Chase');
  });
});
