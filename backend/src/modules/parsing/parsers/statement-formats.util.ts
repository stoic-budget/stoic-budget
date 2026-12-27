import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { decodeEntities } from '../helpers/markup-entities.helper';
import { joinStatementBlocks, type StatementBlock } from '../helpers/statement-blocks.helper';
import type { ParsedStatement, ParsedTransaction } from '../interfaces/parsed-statement.interface';

/**
 * Pure parsers for the interchange formats banks export besides CSV:
 * OFX/QFX (SGML or XML), QIF, ISO 20022 camt.052/053/054 and SWIFT MT940. Each takes
 * the file's text and returns the same shape the bank parsers do, so the
 * import pipeline (dedupe, rules, review) does not know the difference.
 */

/* ----------------------------------------------------------------------- */
/* Format sniffing                                                           */
/* ----------------------------------------------------------------------- */

export type TextStatementFormat = 'ofx' | 'qif' | 'camt' | 'mt940';

/** What a text file is, from its first few kilobytes; null when it is none of them. */
export function sniffStatementFormat(sample: string): TextStatementFormat | null {
  const head = sample.slice(0, 8192);
  if (/OFXHEADER|<OFX>|<\?OFX/i.test(head)) return 'ofx';
  if (/^\s*!(Type|Account|Option)/i.test(head)) return 'qif';
  if (/BkToCstmrStmt|BkToCstmrAcctRpt|BkToCstmrDbtCdtNtfctn|camt\.05[234]/i.test(head))
    return 'camt';
  if (/^\s*(\{1:|:20:)/.test(head) && /:61:/.test(sample)) return 'mt940';
  return null;
}

/* ----------------------------------------------------------------------- */
/* OFX / QFX                                                                 */
/* ----------------------------------------------------------------------- */

const ofxDate = (value: string | undefined): Date | null => {
  if (!value) return null;
  const digits = value.replace(/\[.*$/, '').trim();
  const match = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?/.exec(digits);
  if (!match) return null;
  const [, y, m, d, hh = '0', mm = '0', ss = '0'] = match;
  return new Date(
    Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)),
  );
};

/** The value of the first `<TAG>value` or `<TAG>value</TAG>` in a block. */
function ofxTag(block: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
  return match ? decodeEntities(match[1].trim()) : undefined;
}

/**
 * A row a bank-sync pull marks as pending (`bank-sync-ofx.util.ts`). OFX has
 * no word for it, so the mark is a proprietary tag, which the OFX spec writes
 * with a dotted prefix and other readers skip.
 */
const PENDING_MARK = /<BANKSYNC\.PENDING>\s*Y/i;

/** A lone comma is the decimal mark; with both marks the last one is, the other groups thousands. */
function ofxFigure(value = ''): number {
  const grouped = value.includes(',') && value.includes('.');
  return grouped
    ? (normalizeNumber(value) ?? Number.NaN)
    : Number.parseFloat(value.replace(',', '.'));
}

/** Every account statement (`STMTRS`, `CCSTMTRS`) of the file, each with its own currency. */
export function parseOfx(text: string): ParsedStatement {
  const institution = ofxTag(text, 'ORG');
  const blocks = text.match(/<(CCSTMTRS|STMTRS)>[\s\S]*?<\/\1>/gi) ?? [text];
  return joinStatementBlocks(blocks.map(block => parseOfxBlock(block, institution)));
}

function parseOfxBlock(text: string, institution: string | undefined): StatementBlock {
  const currency = ofxTag(text, 'CURDEF') ?? 'USD';
  const accountNumber = ofxTag(text, 'ACCTID') ?? 'Unknown';
  const transactions: ParsedTransaction[] = [];
  const blocks =
    text.match(/<STMTTRN>[\s\S]*?(?=<STMTTRN>|<\/BANKTRANLIST>|<\/CCSTMTRS>|<\/STMTRS>|$)/gi) ?? [];
  for (const block of blocks) {
    const date = ofxDate(ofxTag(block, 'DTPOSTED')) ?? ofxDate(ofxTag(block, 'DTUSER'));
    const amount = ofxFigure(ofxTag(block, 'TRNAMT'));
    if (!(date && Number.isFinite(amount))) continue;
    const name = ofxTag(block, 'NAME') ?? ofxTag(block, 'PAYEE') ?? '';
    const memo = ofxTag(block, 'MEMO') ?? '';
    transactions.push({
      transactionDate: date,
      documentNumber: ofxTag(block, 'FITID') ?? ofxTag(block, 'CHECKNUM'),
      counterpartyName: name || memo || '',
      paymentPurpose: memo || name,
      ...(amount < 0 ? { debit: Math.abs(amount) } : { credit: amount }),
      currency,
      ...(PENDING_MARK.test(block) ? { pending: true } : {}),
    });
  }
  const balanceEnd = ofxFigure(ofxTag(text, 'BALAMT'));
  const dateFrom = ofxDate(ofxTag(text, 'DTSTART'));
  const dateTo = ofxDate(ofxTag(text, 'DTEND'));
  return {
    metadata: {
      accountNumber,
      currency,
      institution,
      ...(dateFrom && { dateFrom }),
      ...(dateTo && { dateTo }),
      ...(Number.isFinite(balanceEnd) ? { balanceEnd } : {}),
    },
    transactions,
  };
}

/* ----------------------------------------------------------------------- */
/* QIF                                                                       */
/* ----------------------------------------------------------------------- */

export { parseQif } from './qif-format.util';

/* ----------------------------------------------------------------------- */
/* camt.052 / camt.053 / camt.054 (ISO 20022)                                */
/* ----------------------------------------------------------------------- */

export { parseCamt053 } from './camt-format.util';

/* ----------------------------------------------------------------------- */
/* MT940                                                                     */
/* ----------------------------------------------------------------------- */

const mt940Date = (yymmdd: string): Date | null => {
  const match = /^(\d{2})(\d{2})(\d{2})$/.exec(yymmdd);
  if (!match) return null;
  const year = 2000 + Number(match[1]);
  return new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[3])));
};

const mt940Amount = (value: string): number => Number.parseFloat(value.replace(',', '.'));

/** A line that ends a message: `-`, or `-}` with the SWIFT trailer after it. */
const MT940_MESSAGE_END = /^-(?:\}.*)?\s*$/;

/**
 * The messages of a file. A message ends with its closing balance: the `-`
 * line after it, or the next `:20:` when the bank writes no `-`. Before the
 * closing balance a `-` or `:20:` line is text of the `:86:` above it.
 */
function mt940Messages(text: string): string[] {
  const parts: string[][] = [[]];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const current = parts[parts.length - 1];
    const closed = current.some(item => /^:62[FM]:/.test(item));
    if (closed && MT940_MESSAGE_END.test(line)) {
      parts.push([]);
    } else if (closed && line.startsWith(':20:')) {
      parts.push([line]);
    } else {
      current.push(line);
    }
  }
  return parts.map(lines => lines.join('\n')).filter(part => /^:\d{2}[A-Z]?:/m.test(part));
}

/**
 * Every message of the file. An account is named by its bank code, the part of
 * `:25:` before the slash, as it always was; the whole `:25:` tells apart two
 * accounts of one bank in the same file.
 */
export function parseMt940(text: string): ParsedStatement {
  const messages = mt940Messages(text);
  const blocks = (messages.length ? messages : [text]).map(parseMt940Message);
  const bankCode = (account: string) => account.split('/')[0].trim();
  const accounts = blocks.map(block => block.metadata.accountNumber);
  return joinStatementBlocks(
    blocks.map((block, index) => {
      const code = bankCode(accounts[index]);
      const sharing = new Set(accounts.filter(account => bankCode(account) === code));
      return sharing.size > 1
        ? block
        : { ...block, metadata: { ...block.metadata, accountNumber: code } };
    }),
  );
}

/** Statement and page number (`:28C:00123/001`) as one sortable number. */
function mt940Sequence(value: string | undefined): number | undefined {
  const match = /^(\d+)(?:\/(\d+))?/.exec(value ?? '');
  return match ? Number(match[1]) * 100_000 + Number(match[2] ?? 0) : undefined;
}

function parseMt940Message(text: string): StatementBlock {
  // Fields span lines until the next ":NN:" tag.
  const unfolded = text.replace(/\r?\n(?!:\d{2}[A-Z]?:|-\s*$)/g, '\n');
  const fields: Array<{ tag: string; value: string }> = [];
  for (const match of unfolded.matchAll(
    /:(\d{2}[A-Z]?):([\s\S]*?)(?=\n:\d{2}[A-Z]?:|\n-\s*$|$)/g,
  )) {
    fields.push({ tag: match[1], value: match[2].trim() });
  }
  const field = (tag: string) => fields.find(item => item.tag === tag)?.value;
  // The whole field; `parseMt940` shortens it to the bank code when that is enough.
  const accountNumber = (field('25') ?? 'Unknown').trim();
  const opening = field('60F') ?? field('60M') ?? '';
  const closing = field('62F') ?? field('62M') ?? '';
  const balance = (value: string) => {
    const match = /^([CD])(\d{6})([A-Z]{3})([\d,.]+)/.exec(value);
    if (!match) return { amount: undefined, currency: undefined };
    const amount = mt940Amount(match[4]);
    return { amount: match[1] === 'D' ? -amount : amount, currency: match[3] };
  };
  const openingBalance = balance(opening);
  const closingBalance = balance(closing);
  const currency = openingBalance.currency ?? closingBalance.currency ?? 'EUR';

  const transactions: ParsedTransaction[] = [];
  for (let i = 0; i < fields.length; i += 1) {
    if (fields[i].tag !== '61') continue;
    const line = fields[i].value;
    // The type is a letter and three alphanumerics: NMSC, or a bank's own code such as N426.
    const match =
      /^(\d{6})(\d{4})?(R?[CD])([A-Z])?([\d,]+)([A-Z][A-Z\d]{3})([^/\n]*)(?:\/\/(.*))?/.exec(
        line.replace(/\n.*/s, ''),
      );
    if (!match) continue;
    const date = mt940Date(match[1]);
    const amount = mt940Amount(match[5]);
    if (!(date && Number.isFinite(amount))) continue;
    // RD reverses a debit (money back), RC reverses a credit (money out).
    const isDebit = match[3] === 'D' || match[3] === 'RC';
    const info = fields[i + 1]?.tag === '86' ? fields[i + 1].value.replace(/\s+/g, ' ') : '';
    // Structured :86: (German banks): ?20..?29 purpose, going on in ?60..?63 once
    // those are full; ?32/?33 counterparty name.
    const structured = info.includes('?');
    const purpose = structured
      ? (info.match(/\?(?:2\d|6[0-3])([^?]*)/g) ?? [])
          .map(part => part.slice(3).trim())
          .join(' ')
          .trim()
      : info;
    const counterparty = structured
      ? (info.match(/\?3[23]([^?]*)/g) ?? [])
          .map(part => part.slice(3).trim())
          .join(' ')
          .trim()
      : '';
    transactions.push({
      transactionDate: date,
      documentNumber: (match[7] ?? '').trim() || undefined,
      counterpartyName: counterparty || purpose || match[6] || '',
      paymentPurpose: purpose || info,
      ...(isDebit ? { debit: amount } : { credit: amount }),
      currency,
    });
  }
  const sequence = mt940Sequence(field('28C') ?? field('28'));
  return {
    metadata: {
      accountNumber,
      currency,
      balanceStart: openingBalance.amount,
      balanceEnd: closingBalance.amount,
    },
    transactions,
    ...(sequence !== undefined && { sequence }),
  };
}
