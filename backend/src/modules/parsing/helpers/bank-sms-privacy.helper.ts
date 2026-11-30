import { type Money, moneyIn } from './bank-sms-money.helper';
import { blank, notMoneySpans, type Span } from './bank-sms-text.helper';
import {
  BALANCE_WORDS,
  firstIndexOf,
  OTP_WORDS,
  SHARE_WARNING,
} from './money-direction-words.helper';

const HIDDEN = '•••';
/** Words close before a figure that make it a balance or a limit. */
const LOOK_BACK = 30;
/** Any word naming a code: hiding one that is not a code costs little. */
const CODE_WORDS = /(?<![\p{L}])(?:code|pin|passcode|код|пароль)(?![\p{L}])|קוד|סיסמה/iu;
const CODE = /(?<![\p{L}\d.,])(?:\d{4,8}|\d{3}\s\d{3})(?![\d.,]?\d)/gu;

/** The figure of a money span, without the currency around it. */
function figureOf(text: string, money: Span): Span {
  const part = text.slice(money.start, money.end);
  const first = part.search(/\d/);
  const last = part.length - [...part].reverse().join('').search(/\d/);
  return { start: money.start + first, end: money.start + last };
}

/**
 * A bank's message as it may be kept with its row, for the person to check the
 * row against: the balance and limit it reports and any code it carries are
 * hidden ("Avl Bal Rs •••"); the payment, the payee and the card's last digits
 * stay.
 */
export function withoutPrivateFigures(message: string): string {
  const text = message.replace(/\r/g, '');
  const warnings = Array.from(text.matchAll(SHARE_WARNING), match => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
  const masked = blank(text, [...warnings, ...notMoneySpans(text)]);
  const money = moneyIn(masked);
  const hidden: Span[] = money
    .filter((candidate: Money, index) => {
      const from = Math.max(money[index - 1]?.end ?? 0, candidate.start - LOOK_BACK);
      return firstIndexOf(BALANCE_WORDS, text.slice(from, candidate.start)) >= 0;
    })
    .map(candidate => figureOf(text, candidate));
  if (firstIndexOf(OTP_WORDS, text) >= 0 || CODE_WORDS.test(text)) {
    for (const code of blank(masked, money).matchAll(CODE)) {
      hidden.push({ start: code.index ?? 0, end: (code.index ?? 0) + code[0].length });
    }
  }
  return hidden
    .sort((a, b) => b.start - a.start)
    .reduce((kept, span) => kept.slice(0, span.start) + HIDDEN + kept.slice(span.end), text);
}
