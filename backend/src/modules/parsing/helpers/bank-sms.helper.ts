import { roundToScale } from '../../../common/utils/money.util';
import { type Money, moneyIn, paymentOf } from './bank-sms-money.helper';
import {
  blank,
  cardTailOf,
  dayOfMessage,
  hasStandaloneCode,
  notMoneySpans,
} from './bank-sms-text.helper';
import {
  CREDIT_MARK,
  CREDIT_WORDS,
  CREDITED_WORDS,
  CYRILLIC_BALANCE,
  DEBIT_MARK,
  DEBIT_WORDS,
  DEBITED_WORDS,
  FAILED_WORDS,
  firstIndexOf,
  NOT_PAYMENT_WORDS,
  NOTICE_WORDS,
  OTP_WORDS,
  PROMO_WORDS,
  SHARE_WARNING,
} from './money-direction-words.helper';

/**
 * Reads the text message a bank sends after a payment ("Rs.450.00 debited
 * from A/c XX0001 on 30-11-26 to VPA acme.store@okbank") into one
 * transaction. No bank's own wording is assumed: the amount is the figure
 * beside a currency that no balance, limit or fee word comes right before;
 * the direction is the first word saying money moved ("debited", "received"),
 * else a printed DR or CR, else the first noun ("Purchase"); the payee
 * follows "at", "to", "from" and their kin, or the amount itself.
 */
export interface ParsedSms {
  /** Always positive; `direction` says which way it went. */
  amount: number;
  /** ISO code, or null when the message prints none. */
  currency: string | null;
  /** Null when the message says neither: the caller decides. */
  direction: 'debit' | 'credit' | null;
  /** YYYY-MM-DD. */
  date: string;
  merchant: string | null;
  cardTail: string | null;
}

/** A message that is not a payment. A one-time code is never kept, not even its text. */
export interface SkippedSms {
  ignored: 'otp' | 'promo' | 'notice' | 'failed' | 'no_amount';
}

export type SmsReading = ParsedSms | SkippedSms;

export const isSkippedSms = (reading: SmsReading): reading is SkippedSms => 'ignored' in reading;

type Direction = ParsedSms['direction'];

function firstOf(debit: RegExp, credit: RegExp, text: string): Direction {
  const debitAt = firstIndexOf(debit, text);
  const creditAt = firstIndexOf(credit, text);
  if (debitAt < 0 && creditAt < 0) {
    return null;
  }
  return creditAt < 0 || (debitAt >= 0 && debitAt < creditAt) ? 'debit' : 'credit';
}

/** Whether the message says money has moved: a past tense, or a printed DR or CR. */
function moved(text: string): boolean {
  return (
    firstOf(DEBITED_WORDS, CREDITED_WORDS, text) !== null ||
    firstOf(DEBIT_MARK, CREDIT_MARK, text) !== null
  );
}

function directionOf(text: string): Direction {
  return (
    firstOf(DEBITED_WORDS, CREDITED_WORDS, text) ??
    firstOf(DEBIT_MARK, CREDIT_MARK, text) ??
    firstOf(DEBIT_WORDS, CREDIT_WORDS, text)
  );
}

/** Words a payee follows, the ones a payment uses first; a credit reads them the other way round. */
const PAID_TO =
  /(?<![\p{L}])(?:at|to|towards|info:?|merchant:?|payee:?|desc(?:ription)?:?|narration:?|в|у|אצל|בבית\s+העסק)\s+|(?<![\p{L}])ב-/giu;
const PAID_BY = /(?<![\p{L}])(?:from|by|от|מאת)\s+/giu;
/** A result an SMS prints right after the payee: "… to ACME STORE successful." */
const RESULT_WORD =
  'credited|debited|charged|deducted|deposited|reversed|refunded|processed|authori[sz]ed|successful(?:ly)?|completed|approved';
/**
 * The payee ends before a result word only when the word ends it: at the end, at punctuation, before
 * another result ("completed successfully") or a joining word. "Pre Approved Motors via UPI" and
 * "Pre Approved for Kids" keep their name: "for" and "and" are not joining words here.
 */
const WORD_END = new RegExp(
  '\\s+(?:on|via|using|ref|avl|available|bal|balance|thru|through|with|is|was|has|for|upi|txn|date|dt|at|not|to|from|by)(?![\\p{L}])' +
    `|\\s+(?:${RESULT_WORD})(?=(?:\\s+(?:${RESULT_WORD})(?![\\p{L}]))*\\s*(?:$|[.,;!]|\\s(?:to|from|in|into|on|at|via|by|with)(?![\\p{L}])))` +
    '|\\s+(?:בתאריך|ביום|יתרה|יתרת|הוא)' +
    '|\\s+(?:не\\s+)?(?:был[аио]?\\s+)?отмен[её]н[аоы]?(?![\\p{L}])' +
    '|\\s+[\\u200e\\u200f]*(?:לא[\\s\\u200e\\u200f]+)?[וש]?בוטל[הו]?(?![\\p{L}])' +
    '|[;,!\\n(]|\\.(?:\\s|$)|\\s\\+?\\d{6,}|\\s\\d{1,2}[./-]\\d{1,2}',
  'iu',
);
/**
 * The payee also ends before a balance in Russian or Kazakh, "Доступный остаток" and "Кредитный лимит"
 * included, and before the account the money landed in: "from ACME STORE (received) in your Savings a/c XX0001".
 */
const PAYEE_END = new RegExp(
  `${WORD_END.source}|\\s+(?:(?:кредитн|доступн)\\p{L}*\\s+)?(?:${CYRILLIC_BALANCE.join('|')})(?![\\p{L}])` +
    '|\\s+(?:(?:received|credited|deposited)\\s+)?(?:in|into)\\s+(?:(?:your|the)\\s+)?(?:[\\p{L}\\d]+\\s+){0,3}?(?:a\\/c|acc|acct|account)(?![\\p{L}])',
  'iu',
);
/** A payee does not start with a word that only joins or reports: "on 09-Sep-2025", "of airtime", "отменено". */
const FUNCTION_WORD =
  /^(?:on|of|at|to|for|from|via|is|was|the|and|in|отмен[её]н[аоы]?|аударды(?:ңыз)?|түсті|қайтарылды)(?![\p{L}])/iu;
const OTHER_SIDE_CREDITED = /[;.]\s*([^;.\n]{2,60}?)\s+credited(?![\p{L}])/iu;
/** What a bank names after "from" or "to" that is the person's own account, not the other side. */
const OWN_ACCOUNT =
  /^(?:your|you|card|xx|the\s+account|ваш|счет|счёт|карт|dr|cr)(?![\p{L}])|(?<![\p{L}])(?:a\/c|acc|acct|account)(?![\p{L}])|[x*•]{2,}\d|\*\d/iu;
/** How the money travelled, not who sent it: "by NEFT from ACME LTD", "by IMPS transfer from …". */
const TRANSFER_RAIL = /^(?:neft|imps|rtgs|nach|ecs|ach)(?:\s+(?:transfer|txn))?$/i;
/** A figure with its currency: "Rs 500", "USD 12". */
const STARTS_WITH_MONEY = /^(?:[A-Z]{3}|rs\.?|[$€£₹₪₦₸₽])\s?\d/iu;

function payeeAt(text: string, from: number): string | null {
  const rest = text
    .slice(from, from + 80)
    .replace(/^[\s:.\-–—]+/, '')
    // "0507076617 - ADJOA MENSAH", "ACME BANK ACCOUNT - 4050234567890 - EFUA DONKOR": the name after the number.
    .replace(/^(?:[^\d\n]*?[-–]\s*)?\+?\d{5,}\s*[-–]\s*/u, '');
  const end = rest.search(PAYEE_END);
  let payee = (end < 0 ? rest : rest.slice(0, end))
    .replace(/[\s:.\-–—]+$/, '')
    .replace(/^(?:vpa|upi|pos)(?:[-/\s]+|$)/i, '');
  // "UPI/412345678901/ACME STORE": the last part that has a letter.
  if (payee.includes('/') && !/^a\/c/i.test(payee)) {
    payee =
      payee
        .split('/')
        .filter(part => /\p{L}/u.test(part))
        .pop()
        ?.trim() ?? '';
  }
  const handle = payee.match(/^([\w.-]+)@[\w.-]+$/);
  if (handle) {
    payee = handle[1].replace(/[._-]+/g, ' ');
  }
  const ok =
    payee.length >= 2 &&
    !FUNCTION_WORD.test(payee) &&
    /\p{L}/u.test(payee) &&
    !/^\d/.test(payee) &&
    !OWN_ACCOUNT.test(payee) &&
    !TRANSFER_RAIL.test(payee) &&
    !STARTS_WITH_MONEY.test(payee) &&
    firstIndexOf(DEBIT_WORDS, payee) !== 0 &&
    firstIndexOf(CREDIT_WORDS, payee) !== 0 &&
    firstIndexOf(DEBITED_WORDS, payee) !== 0 &&
    firstIndexOf(CREDITED_WORDS, payee) !== 0 &&
    firstIndexOf(NOT_PAYMENT_WORDS, payee) !== 0;
  return ok ? payee : null;
}

function merchantOf(text: string, payment: Money, direction: Direction): string | null {
  // "…debited for Rs 756.03 on 04/06/2024; ACME Store credited.": the other side, named by its credit.
  const otherSide = direction === 'debit' ? text.match(OTHER_SIDE_CREDITED) : null;
  const named = otherSide ? payeeAt(otherSide[1], 0) : null;
  if (named) {
    return named;
  }
  const marks = direction === 'credit' ? [PAID_BY, PAID_TO] : [PAID_TO, PAID_BY];
  for (const pattern of marks) {
    for (const mark of text.matchAll(pattern)) {
      const payee = payeeAt(text, (mark.index ?? 0) + mark[0].length);
      if (payee) {
        return payee;
      }
    }
  }
  return payeeAt(text, payment.end);
}

/** A pasted run of messages, one per paragraph. */
export function splitSmsBatch(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map(message => message.trim())
    .filter(Boolean);
}

/**
 * Reads one message; `received` is when it arrived, the date when it prints
 * none. A code, an offer or a reminder is a payment only when the message
 * also says money moved ("Rs 500 debited … never share your OTP").
 */
export function parseBankSms(input: string, received: Date): SmsReading {
  const text = input.replace(/[  ]/g, ' ').replace(/−/g, '-').replace(/\r/g, '');
  const warnings = Array.from(text.matchAll(SHARE_WARNING), match => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
  const said = blank(text, warnings);
  const masked = blank(text, [...warnings, ...notMoneySpans(text)]);
  const money = moneyIn(masked);
  const hasMoved = moved(said);
  if (firstIndexOf(FAILED_WORDS, said) >= 0) {
    return { ignored: 'failed' };
  }
  if (!hasMoved && firstIndexOf(OTP_WORDS, said) >= 0 && hasStandaloneCode(blank(masked, money))) {
    return { ignored: 'otp' };
  }
  if (!hasMoved && firstIndexOf(PROMO_WORDS, said) >= 0) {
    return { ignored: 'promo' };
  }
  if (!hasMoved && firstIndexOf(NOTICE_WORDS, said) >= 0) {
    return { ignored: 'notice' };
  }
  const payment = paymentOf(masked, money);
  if (!payment) {
    return { ignored: 'no_amount' };
  }
  const direction = directionOf(said);
  return {
    amount: roundToScale(payment.amount, payment.currency),
    currency: payment.currency,
    direction,
    date: dayOfMessage(text, received),
    merchant: merchantOf(text, payment, direction),
    cardTail: cardTailOf(text),
  };
}
