/**
 * Words a bank uses in a short message to say which way money moved, and the
 * ones around a figure that is not the payment (a balance, a limit, a fee).
 *
 * Stems match from the start of a word ("debit" in "debited", "списан" in
 * "списана"). Hebrew glues prepositions to the word ("בכרטיס", "וחויב"), so
 * its stems match anywhere. JavaScript's `\b` knows only ASCII letters, hence
 * the Unicode lookbehinds.
 */

const START = '(?<![\\p{L}\\p{N}])';

function stems(latinAndCyrillic: string[], hebrew: string[]): RegExp {
  const words = latinAndCyrillic.map(word => `${START}${word}`);
  return new RegExp([...words, ...hebrew].join('|'), 'giu');
}

/** Money left the account. */
export const DEBIT_WORDS = stems(
  [
    'debit(?!\\s*card)',
    'spent',
    'purchase',
    'paid',
    'payment\\s+of',
    'sent',
    'withdraw',
    'charged',
    'deducted',
    'used\\s+for',
    'transferred\\s+to',
    'списан',
    'списание',
    'покупка',
    'оплата',
    'снятие',
    'выдача',
    'перевод\\s+на',
  ],
  ['חויב', 'חיוב', 'עסקה', 'משיכה', 'תשלום'],
);

/** Money came in. "Credit card" names a card, not a credit. */
export const CREDIT_WORDS = stems(
  [
    'credit(?!\\s*card)',
    'received',
    'deposit',
    'refund',
    'revers',
    'зачислен',
    'зачисление',
    'поступлен',
    'пополнение',
    'возврат',
    'получен',
  ],
  ['זוכה', 'זיכוי', 'הופקד', 'הפקדה', 'התקבל'],
);

/** A figure after one of these is what the account holds, or what the bank charged on top. */
export const NOT_PAYMENT_WORDS = stems(
  [
    'bal(?:ance)?',
    'avl',
    'avail',
    'available',
    'limit',
    'lmt',
    'transaction\\s+cost',
    'fee',
    'charges',
    'остаток',
    'баланс',
    'доступно',
    'комисси',
    'лимит',
  ],
  ['יתרה', 'יתרת', 'מסגרת', 'עמלה'],
);

/** A one-time code, which is never stored. */
export const OTP_WORDS = stems(
  [
    'otp',
    'one[\\s-]time\\s+(?:password|passcode|code)',
    'verification\\s+code',
    'security\\s+code',
    'код\\s+подтверждения',
    'одноразовый',
    'пароль',
  ],
  ['קוד אימות', 'סיסמה חד'],
);

/** The warning many payment messages end with: it names a code without carrying one. */
export const SHARE_WARNING =
  /(?:never|do\s+not|don['’]t)\s+share[^.!\n]*|не\s+сообщайте[^.!\n]*|אין\s+למסור[^.!\n]*/giu;

/** An offer, not a payment. */
export const PROMO_WORDS = stems(
  [
    'offer',
    'win',
    'discount',
    'sale',
    'apply\\s+now',
    'pre-?approved',
    'eligible',
    'up\\s*to',
    'скидк',
    'акци',
    'выгод',
  ],
  ['מבצע', 'הנחה'],
);

/** Where the first word of `pattern` starts in `text`, or -1. */
export function firstIndexOf(pattern: RegExp, text: string): number {
  pattern.lastIndex = 0;
  const match = pattern.exec(text);
  pattern.lastIndex = 0;
  return match?.index ?? -1;
}
