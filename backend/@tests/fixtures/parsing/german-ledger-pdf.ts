import { PDFDocument, StandardFonts } from 'pdf-lib';

/** An invented ACME Bank statement with German column headings (#1769). */
export const GERMAN = [
  'Kartenzahlung ACME Store',
  'Gehalt Example Employer GmbH',
  'Lastschrift Example Utilities',
  'Überweisung Member One',
  'Gutschrift ACME Store',
];
export const ENGLISH = [
  'Card payment ACME Store',
  'Salary Example Employer Ltd',
  'Direct debit Example Utilities',
  'Transfer Member One',
  'Refund ACME Store',
];
// Soll (out), Haben (in), Saldo (running balance) from an opening 2.500,00.
const MONEY: [string, string, string][] = [
  ['1.240,50', '', '1.259,50'],
  ['', '3.200,00', '4.459,50'],
  ['85,20', '', '4.374,30'],
  ['400,00', '', '3.974,30'],
  ['', '19,99', '3.994,29'],
];
const DAYS = ['02.03.2026', '05.03.2026', '10.03.2026', '15.03.2026', '20.03.2026'];

type Placed = { text: string; top: number; x?: number; right?: number };

export const GERMAN_HEADINGS = ['Buchungstag', 'Verwendungszweck', 'Soll', 'Haben', 'Saldo'];
// The issue's control: the same table under English headings is read right.
export const ENGLISH_HEADINGS = ['Date', 'Description', 'Debit', 'Credit', 'Balance'];

// One amount column instead of two, written as `amount` prints a row's money out or money in.
export type OneColumn = (out: string, into: string) => string;

export async function germanLedgerPdf(
  headings: string[],
  descriptions: string[],
  amount?: OneColumn,
): Promise<Buffer> {
  const lines: Placed[] = [
    { text: 'ACME Bank', x: 40, top: 40 },
    { text: 'Kontoauszug 03/2026', x: 40, top: 55 },
    { text: 'Kontoinhaber: Member One', x: 40, top: 70 },
    { text: 'IBAN: DE00 1234 5678 9012 3456 78', x: 40, top: 85 },
    { text: 'Währung: EUR', x: 40, top: 100 },
    { text: 'Alter Kontostand: 2.500,00 EUR', x: 40, top: 115 },
    { text: headings[0], x: 40, top: 140 },
    { text: headings[1], x: 110, top: 140 },
    ...headings.slice(2).map((text, at) => ({
      text,
      right: (amount ? [430, 520] : [360, 430, 520])[at],
      top: 140,
    })),
  ];
  // With no closing balance to check against, a wrong reading cannot be outvoted by a right one.
  if (!amount) lines.push({ text: 'Neuer Kontostand: 3.994,29 EUR', x: 40, top: 270 });
  descriptions.forEach((description, index) => {
    const top = 160 + index * 18;
    const [out, into, balance] = MONEY[index];
    lines.push({ text: DAYS[index], x: 40, top }, { text: description, x: 110, top });
    if (amount) {
      lines.push({ text: amount(out, into), right: 430, top });
    } else {
      if (out) lines.push({ text: out, right: 360, top });
      if (into) lines.push({ text: into, right: 430, top });
    }
    lines.push({ text: balance, right: 520, top });
  });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  for (const line of lines) {
    const x = line.x ?? (line.right as number) - font.widthOfTextAtSize(line.text, 9);
    page.drawText(line.text, { x, y: 800 - line.top - 9, size: 9, font });
  }
  return Buffer.from(await doc.save());
}
