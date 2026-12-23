import { parseCamt053, sniffStatementFormat } from '@/modules/parsing/parsers/statement-formats.util';

const IBAN = 'DE89370400440532013000';
const PAYEE_IBAN = 'NL91ABNA0417164300';
const PAYEE_BIC = 'ABNANL2A';

const document = (wrapper: string, body: string, schema = 'camt.053.001.02') => `<?xml version="1.0"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:${schema}">
<${wrapper}>${body}</${wrapper}>
</Document>`;

const entry = (amount: string, side: 'DBIT' | 'CRDT', details: string, ref = 'ENTRY-1') =>
  `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>${side}</CdtDbtInd>
<BookgDt><Dt>2026-09-10</Dt></BookgDt><AcctSvcrRef>${ref}</AcctSvcrRef>
<NtryDtls>${details}</NtryDtls></Ntry>`;

const payment = (opts: { amount?: string; name: string; purpose: string; ref?: string }) =>
  `<TxDtls>${opts.ref ? `<Refs><EndToEndId>${opts.ref}</EndToEndId></Refs>` : ''}
${opts.amount ? `<Amt Ccy="EUR">${opts.amount}</Amt>` : ''}
<RltdPties><Cdtr><Nm>${opts.name}</Nm></Cdtr></RltdPties>
<RmtInf><Ustrd>${opts.purpose}</Ustrd></RmtInf></TxDtls>`;

const ACCOUNT = `<Acct><Id><IBAN>${IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>`;
const statement = (body: string) => document('BkToCstmrStmt', `<Stmt>${ACCOUNT}${body}</Stmt>`);

describe('camt entries', () => {
  describe('entry status (#1821)', () => {
    const withStatus = (status: string, amount: string, ref: string) =>
      entry(amount, 'DBIT', payment({ name: 'ACME Store', purpose: 'Buds' }), ref).replace(
        '<BookgDt>',
        `${status}<BookgDt>`,
      );

    it('marks pending entries pending, in both spellings of the status', () => {
      const body =
        withStatus('<Sts><Cd>BOOK</Cd></Sts>', '10.00', 'BOOKED') +
        withStatus('<Sts><Cd>PDNG</Cd></Sts>', '25.00', 'PENDING') +
        withStatus('<Sts>PDNG</Sts>', '5.00', 'PENDING-V2');
      const rows = parseCamt053(statement(body)).transactions;

      expect(rows.map(row => [row.documentNumber, row.pending === true])).toEqual([
        ['BOOKED', false],
        ['PENDING', true],
        ['PENDING-V2', true],
      ]);
    });

    it('imports no row for an information-only entry, in either spelling: nothing is booked, ever', () => {
      const body =
        withStatus('<Sts><Cd>BOOK</Cd></Sts>', '10.00', 'BOOKED') +
        withStatus('<Sts>INFO</Sts>', '40.00', 'NOTICE') +
        withStatus('<Sts><Cd>INFO</Cd></Sts>', '15.00', 'NOTICE-V2');
      const rows = parseCamt053(statement(body)).transactions;

      expect(rows.map(row => row.documentNumber)).toEqual(['BOOKED']);
    });

    it('takes an entry with no status as booked, whatever its payment details hold', () => {
      const body = withStatus('', '10.00', 'PLAIN').replace('<TxDtls>', '<TxDtls><Sts>PDNG</Sts>');
      const [row] = parseCamt053(statement(body)).transactions;
      expect(row.pending).toBeUndefined();
    });

    it('marks every payment of a pending batch pending', () => {
      const body = entry(
        '30.00',
        'DBIT',
        payment({ amount: '10.00', name: 'Member One', purpose: 'A' }) +
          payment({ amount: '20.00', name: 'Member Two', purpose: 'B' }),
      ).replace('<BookgDt>', '<Sts><Cd>PDNG</Cd></Sts><BookgDt>');
      const rows = parseCamt053(statement(body)).transactions;

      expect(rows.map(row => [row.debit, row.pending])).toEqual([
        [10, true],
        [20, true],
      ]);
    });
  });

  it('splits a batch entry into one row per payment', () => {
    const rent = { amount: '700.00', name: 'Member One', purpose: 'Rent', ref: 'E2E-RENT' };
    const club = { amount: '50.00', name: 'Member Two', purpose: 'Club fee', ref: 'E2E-CLUB' };
    const parsed = parseCamt053(statement(entry('750.00', 'DBIT', payment(rent) + payment(club))));

    expect(parsed.transactions).toMatchObject([
      { debit: 700, counterpartyName: rent.name, paymentPurpose: rent.purpose, documentNumber: rent.ref },
      { debit: 50, counterpartyName: club.name, paymentPurpose: club.purpose, documentNumber: club.ref },
    ]);
  });

  it('numbers the entry reference when the payments carry none, so dedupe keeps them apart', () => {
    const body = entry(
      '30.00',
      'DBIT',
      payment({ amount: '10.00', name: 'ACME Store', purpose: 'Buds' }) +
        payment({ amount: '20.00', name: 'ACME Store', purpose: 'Cable', ref: 'NOTPROVIDED' }),
      'BATCH-7',
    );
    const refs = parseCamt053(statement(body)).transactions.map(t => t.documentNumber);
    expect(refs).toEqual(['BATCH-7/1', 'BATCH-7/2']);
  });

  it('keeps one row when the payments do not add up to the entry', () => {
    const body = entry(
      '100.00',
      'DBIT',
      payment({ amount: '10.00', name: 'Member One', purpose: 'A' }) +
        payment({ amount: '20.00', name: 'Member Two', purpose: 'B' }),
    );
    expect(parseCamt053(statement(body)).transactions).toMatchObject([{ debit: 100 }]);
  });

  it('keeps one row when a payment states no amount', () => {
    const body = entry(
      '30.00',
      'DBIT',
      payment({ amount: '10.00', name: 'Member One', purpose: 'A' }) +
        payment({ name: 'Member Two', purpose: 'B' }),
    );
    expect(parseCamt053(statement(body)).transactions).toHaveLength(1);
  });

  it('reads a payment amount from the instructed transaction amount', () => {
    const detail = (amount: string, name: string) =>
      `<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">${amount}</Amt></TxAmt></AmtDtls>
<RltdPties><Dbtr><Nm>${name}</Nm></Dbtr></RltdPties></TxDtls>`;
    const body = entry('15.00', 'CRDT', detail('5.00', 'Member One') + detail('10.00', 'Member Two'));
    expect(parseCamt053(statement(body)).transactions).toMatchObject([
      { credit: 5, counterpartyName: 'Member One' },
      { credit: 10, counterpartyName: 'Member Two' },
    ]);
  });

  it('does not take a charge for the payment amount', () => {
    const detail = (amount: string, name: string) =>
      `<TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">${amount}</Amt></TxAmt></AmtDtls>
<Chrgs><Rcrd><Amt Ccy="EUR">0.50</Amt></Rcrd></Chrgs>
<RltdPties><Cdtr><Nm>${name}</Nm></Cdtr></RltdPties></TxDtls>`;
    const body = entry('30.00', 'DBIT', detail('10.00', 'Member One') + detail('20.00', 'Member Two'));
    expect(parseCamt053(statement(body)).transactions).toMatchObject([
      { debit: 10, counterpartyName: 'Member One' },
      { debit: 20, counterpartyName: 'Member Two' },
    ]);
  });

  it('keeps one row when a payment states no amount, even if the others add up', () => {
    const body = entry(
      '30.00',
      'DBIT',
      payment({ amount: '30.00', name: 'Member One', purpose: 'A' }) +
        payment({ name: 'Member Two', purpose: 'B' }),
    );
    expect(parseCamt053(statement(body)).transactions).toMatchObject([{ debit: 30 }]);
  });

  it('keeps one row when the payments are in another currency', () => {
    const detail = (amount: string) =>
      `<TxDtls><Amt Ccy="USD">${amount}</Amt><RltdPties><Cdtr><Nm>Member One</Nm></Cdtr></RltdPties></TxDtls>`;
    const body = entry('30.00', 'DBIT', detail('10.00') + detail('20.00'));
    expect(parseCamt053(statement(body)).transactions).toMatchObject([{ debit: 30, currency: 'EUR' }]);
  });

  it('gives a batch kept whole no one payment\'s account', () => {
    const detail = (amount: string) =>
      `<TxDtls><Amt Ccy="EUR">${amount}</Amt><RltdPties><Cdtr><Nm>Member One</Nm></Cdtr>
<CdtrAcct><Id><IBAN>${PAYEE_IBAN}</IBAN></Id></CdtrAcct></RltdPties></TxDtls>`;
    const [row] = parseCamt053(statement(entry('99.00', 'DBIT', detail('1.00') + detail('2.00'))))
      .transactions;
    expect(row.counterpartyAccount).toBeUndefined();
  });

  it('numbers payments whose own references repeat or equal the entry one', () => {
    const body = entry(
      '30.00',
      'DBIT',
      payment({ amount: '10.00', name: 'Member One', purpose: 'A', ref: 'SAME' }) +
        payment({ amount: '15.00', name: 'Member Two', purpose: 'B', ref: 'SAME' }) +
        payment({ amount: '5.00', name: 'Member Three', purpose: 'C', ref: 'BATCH-9' }),
      'BATCH-9',
    );
    const refs = parseCamt053(statement(body)).transactions.map(t => t.documentNumber);
    expect(refs).toEqual(['SAME', 'BATCH-9/2', 'BATCH-9/3']);
  });

  it('names the party behind an intermediary and reads its account and bank', () => {
    const detail = `<TxDtls><RltdPties>
<Cdtr><Nm>ACME Payments</Nm></Cdtr><CdtrAcct><Id><IBAN>${PAYEE_IBAN}</IBAN></Id></CdtrAcct>
<UltmtCdtr><Nm>ACME Store</Nm></UltmtCdtr></RltdPties>
<RltdAgts><CdtrAgt><FinInstnId><BIC>${PAYEE_BIC}</BIC></FinInstnId></CdtrAgt></RltdAgts>
<RmtInf><Ustrd>Wireless Buds</Ustrd></RmtInf></TxDtls>`;
    expect(parseCamt053(statement(entry('42.00', 'DBIT', detail))).transactions[0]).toMatchObject({
      counterpartyName: 'ACME Store',
      counterpartyAccount: PAYEE_IBAN,
      counterpartyBank: PAYEE_BIC,
    });
  });

  it('does not take NOTPROVIDED for a reference', () => {
    const body = `<Ntry><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
<BookgDt><Dt>2026-09-10</Dt></BookgDt><NtryDtls>${payment({ name: 'ACME Store', purpose: 'Buds', ref: 'NOTPROVIDED' })}</NtryDtls></Ntry>`;
    expect(parseCamt053(statement(body)).transactions[0].documentNumber).toBeUndefined();
  });

  it('falls back to the structured creditor reference for the purpose', () => {
    const detail = `<TxDtls><RltdPties><Cdtr><Nm>ACME Utilities</Nm></Cdtr></RltdPties>
<RmtInf><Strd><CdtrRefInf><Ref>RF18539007547034</Ref></CdtrRefInf></Strd></RmtInf></TxDtls>`;
    expect(parseCamt053(statement(entry('60.00', 'DBIT', detail))).transactions[0].paymentPurpose).toBe(
      'RF18539007547034',
    );
  });

  it('recognises and reads a camt.054 notification', () => {
    const text = document(
      'BkToCstmrDbtCdtNtfctn',
      `<Ntfctn>${ACCOUNT}${entry(
        '12.00',
        'CRDT',
        '<TxDtls><RltdPties><Dbtr><Nm>Member One</Nm></Dbtr></RltdPties></TxDtls>',
      )}</Ntfctn>`,
      'camt.054.001.08',
    );

    expect(sniffStatementFormat(text)).toBe('camt');
    const parsed = parseCamt053(text);
    expect(parsed.metadata.accountNumber).toBe(IBAN);
    expect(parsed.transactions).toMatchObject([{ credit: 12, counterpartyName: 'Member One' }]);
  });

  describe('a file with several statements', () => {
    const OTHER_IBAN = 'NL91ABNA0417164300';
    const balance = (code: string, amount: string) =>
      `<Bal><Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>CRDT</CdtDbtInd></Bal>`;
    const day = (iban: string, open: string, close: string, body: string) =>
      `<Stmt><Acct><Id><IBAN>${iban}</IBAN></Id><Ccy>EUR</Ccy></Acct>${balance('OPBD', open)}${balance('CLBD', close)}${body}</Stmt>`;
    const dated = (amount: string, date: string, ref: string) =>
      entry(amount, 'DBIT', payment({ name: 'ACME Store', purpose: 'Wireless Buds' }), ref).replace(
        '2026-09-10',
        date,
      );

    it('reads every statement of one account: all rows, first opening and last closing balance', () => {
      const text = document(
        'BkToCstmrStmt',
        day(IBAN, '1000.00', '900.00', dated('100.00', '2026-03-02', 'R-1')) +
          day(IBAN, '900.00', '650.00', dated('250.00', '2026-03-03', 'R-2')),
      );
      const parsed = parseCamt053(text);
      expect(parsed.transactions.map(t => t.debit)).toEqual([100, 250]);
      expect(parsed.metadata).toMatchObject({ accountNumber: IBAN, balanceStart: 1000, balanceEnd: 650 });
      expect(parsed.otherAccounts).toBeUndefined();
    });

    it('returns a statement of another account as one of its other accounts', () => {
      const text = document(
        'BkToCstmrStmt',
        day(IBAN, '1000.00', '900.00', dated('100.00', '2026-03-02', 'R-1')) +
          day(OTHER_IBAN, '500.00', '250.00', dated('250.00', '2026-03-02', 'R-2')),
      );
      const parsed = parseCamt053(text);
      expect(parsed.metadata).toMatchObject({ accountNumber: IBAN, balanceStart: 1000, balanceEnd: 900 });
      expect(parsed.transactions.map(t => t.debit)).toEqual([100]);
      expect(parsed.otherAccounts).toHaveLength(1);
      expect(parsed.otherAccounts?.[0].metadata).toMatchObject({
        accountNumber: OTHER_IBAN,
        balanceStart: 500,
        balanceEnd: 250,
      });
      expect(parsed.otherAccounts?.[0].transactions.map(t => t.debit)).toEqual([250]);
    });

    it('takes the oldest opening and newest closing balance when statements come newest first', () => {
      const text = document(
        'BkToCstmrStmt',
        day(IBAN, '900.00', '650.00', dated('250.00', '2026-03-03', 'R-2')) +
          day(IBAN, '1000.00', '900.00', dated('100.00', '2026-03-02', 'R-1')),
      );
      expect(parseCamt053(text).metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 650 });
    });

    it('orders statements of one day by their electronic sequence number', () => {
      const numbered = (seq: string, open: string, close: string, amount: string, ref: string) =>
        day(IBAN, open, close, dated(amount, '2026-03-02', ref)).replace(
          '<Stmt>',
          `<Stmt><ElctrncSeqNb>${seq}</ElctrncSeqNb>`,
        );
      const text = document(
        'BkToCstmrStmt',
        numbered('2', '900.00', '650.00', '250.00', 'R-2') + numbered('1', '1000.00', '900.00', '100.00', 'R-1'),
      );
      expect(parseCamt053(text).metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 650 });
    });

    it('does not date the statement today for a statement without entries or period', () => {
      const text = document(
        'BkToCstmrStmt',
        day(IBAN, '1000.00', '900.00', dated('100.00', '2026-03-02', 'R-1')) + day(IBAN, '900.00', '900.00', ''),
      );
      const parsed = parseCamt053(text);
      expect(parsed.metadata.dateTo.toISOString().slice(0, 10)).toBe('2026-03-02');
      expect(parsed.metadata.balanceEnd).toBe(900);
    });

    it('makes the first account with entries the statement', () => {
      const text = document(
        'BkToCstmrStmt',
        day(OTHER_IBAN, '500.00', '500.00', '') + day(IBAN, '1000.00', '900.00', dated('100.00', '2026-03-02', 'R-1')),
      );
      const parsed = parseCamt053(text);
      expect(parsed.metadata.accountNumber).toBe(IBAN);
      expect(parsed.otherAccounts).toBeUndefined();
    });

    it('reads every report of a camt.052 file', () => {
      const report = (date: string, ref: string) =>
        `<Rpt>${ACCOUNT}${dated('10.00', date, ref)}</Rpt>`;
      const text = document(
        'BkToCstmrAcctRpt',
        report('2026-03-02', 'R-1') + report('2026-03-03', 'R-2'),
        'camt.052.001.08',
      );
      expect(parseCamt053(text).transactions).toHaveLength(2);
    });
  });
});
