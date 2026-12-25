import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GenericPdfParser } from '@/modules/parsing/parsers/generic-pdf.parser';
import {
  ENGLISH,
  ENGLISH_HEADINGS,
  GERMAN,
  GERMAN_HEADINGS,
  germanLedgerPdf,
  type OneColumn,
} from '../../../../fixtures/parsing/german-ledger-pdf';

// Found the way pdf-parser.util.spec finds it. CI's unit job has no pdfplumber, so this skips
// there; in CI the same PDF is read by @tests/e2e/statement-german-ledger.e2e-spec.ts.
const python = [
  process.env.PDF_PARSER_PYTHON,
  path.resolve(process.cwd(), 'backend', '.venv', 'bin', 'python'),
  path.resolve(process.cwd(), '.venv', 'bin', 'python'),
  'python3',
  'python',
]
  .filter((candidate): candidate is string => Boolean(candidate))
  .find(candidate => spawnSync(candidate, ['-c', 'import pdfplumber']).status === 0);
const suite = python ? describe : describe.skip;

suite('a PDF statement with German column headings (#1769)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'german-ledger-'));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  // The parser keeps a file's reading by its path: every PDF gets a name of its own.
  let written = 0;
  const read = async (headings: string[], descriptions: string[], amount?: OneColumn) => {
    process.env.PDF_PARSER_PYTHON = python;
    written += 1;
    const file = path.join(dir, `ledger-${written}.pdf`);
    fs.writeFileSync(file, await germanLedgerPdf(headings, descriptions, amount));
    const { metadata, transactions } = await new GenericPdfParser().parse(file);
    const rows = transactions.map(row => ({
      counterpartyName: row.counterpartyName,
      paymentPurpose: row.paymentPurpose,
      debit: row.debit ?? null,
      credit: row.credit ?? null,
      currency: row.currency,
    }));
    return { metadata, rows };
  };

  it.each([
    ['German', GERMAN],
    ['English', ENGLISH],
  ])('reads Soll as money out, Haben as money in, in EUR, over %s descriptions', async (_, descriptions) => {
    const { metadata, rows } = await read(GERMAN_HEADINGS, descriptions);

    expect(rows.map(row => [row.debit, row.credit])).toEqual([
      [1240.5, null],
      [null, 3200],
      [85.2, null],
      [400, null],
      [null, 19.99],
    ]);
    expect(rows.map(row => row.currency)).toEqual(Array(5).fill('EUR'));
    expect(metadata).toMatchObject({ currency: 'EUR', balanceStart: 2500, balanceEnd: 3994.29 });
    rows.forEach((row, index) => {
      expect(`${row.counterpartyName} ${row.paymentPurpose}`).toContain(descriptions[index]);
    });
    // Payees and texts come out exactly as under English headings, none cut at the front.
    expect(rows).toEqual((await read(ENGLISH_HEADINGS, descriptions)).rows);
  });

  it.each<[string, OneColumn]>([
    ['unsigned', (out, into) => out || into],
    ['signed', (out, into) => (out ? `-${out}` : into)],
    ['suffixed', (out, into) => (out ? `${out} S` : `${into} H`)],
  ])('reads %s amounts under "Betrag Soll / Haben", never the balance', async (_, amount) => {
    const { rows } = await read(
      ['Buchungstag', 'Verwendungszweck', 'Betrag Soll / Haben', 'Saldo'],
      GERMAN,
      amount,
    );

    expect(rows.map(row => [row.debit, row.credit])).toEqual([
      [1240.5, null],
      [null, 3200],
      [85.2, null],
      [400, null],
      [null, 19.99],
    ]);
  });
});
