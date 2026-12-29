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
/** "can be credited", "will be debited", "будет списано": an offer or a notice, not money that moved. */
const NOT_YET = '(?<!(?:(?:will|to|can|may|shall|would)\\s+be|будет|будут)\\s+)';

function stems(latinAndCyrillic: string[], hebrew: string[], prefix = START): RegExp {
  const words = latinAndCyrillic.map(word => `${prefix}${word}`);
  return new RegExp([...words, ...hebrew].join('|'), 'giu');
}

/** What a Russian card charge itself prints between the charge and "отменена": the amount, the card, the place. */
const CHARGE_WORD_RU = '(?:р|руб|коп|тг|на|сумму|по|карте|карта|картой|в|во|был[аио]?)(?![\\p{L}])';
/** "не отменена", "не была отменена": the charge went through. */
const NOT_CANCELLED_RU = '(?<!(?<![\\p{L}])не\\s+(?:был[аио]?\\s+)?)';
/** "отменён: недостаточно средств" is a refusal, not a charge undone. */
const NOT_REFUSED_RU = '(?![\\s:.,—-]*(?:недостаточно|отказ|ошибк))';
/**
 * "… отменена" later in the same clause: the Russian charge named before it was cancelled. Only the
 * charge's own words may stand between, as for the Hebrew one: "заказ отменён" or "подписка отменена"
 * after a purchase means something else was cancelled and the charge went through.
 */
const CANCELLED_LATER_RU =
  `(?:(?![.,;!?](?:\\s|$))(?:[^\\p{Script=Cyrillic}\\n]|${CHARGE_WORD_RU})){0,60}?` +
  `(?<![\\p{L}])${NOT_CANCELLED_RU}отмен[её]н[аоы]?(?![\\p{L}])${NOT_REFUSED_RU}`;
/** A Russian charge: a purchase, a payment, a debit, an operation. */
const CHARGE_RU = '(?<![\\p{L}])(?:покупк|оплат|списани|операци|транзакци|плат[её]ж)\\p{L}*';
/** "Отмена покупки", "Отменено списание", "Отмена операции списания"; not "Отмена покупки невозможна". */
const CANCELLATION_RU =
  `(?<![\\p{L}])(?:отмена|отмен[её]н[аоы]?)[\\s:]+(?:операции\\s+)?${CHARGE_RU}` +
  '(?!(?:(?![.,;!?](?:\\s|$))[^\\n]){0,60}?(?<![\\p{L}])(?:не)?возможн)';

/**
 * Money that has moved, said in the past tense: these settle the direction
 * whatever else the message names ("Purchase reversal: … credited").
 */
export const DEBITED_WORDS = stems(
  [
    'debited',
    'spent',
    'paid',
    // Not "OTP sent to your mobile".
    'sent(?!\\s+you)(?!\\s+to\\s+your\\s+(?:registered\\s+)?(?:mobile|phone|number|e-?mail))',
    'withdrawn',
    'charged',
    'deducted',
    'was\\s+used',
    'transferred\\s+to',
    'purchased',
    'bought',
    // Not "Отмена списания" or "Списание … отменено": a cancelled debit is money back.
    `(?<!отмен\\p{L}*[\\s:]+(?:операции\\s+)?)списан(?!ие${CANCELLED_LATER_RU})`,
    'оплачен',
    'снят[аоы]?(?![\\p{L}])',
    'переведен',
    // Kazakh: "төленді" (paid), "аудардыңыз" (you transferred); not "Сізге … төленді" (paid to you).
    '(?<!(?<![\\p{L}])сізге[^.!?\\n]{0,40})төленді',
    'аудардыңыз',
  ],
  ['חויב', 'נמשך'],
  START + NOT_YET,
);

/** A currency sign, or a code or word that ends where the letters do: "₸", "тг", "RUB". */
const CURRENCY_SIGN = '[₸₽$€£₪₴]';
const CURRENCY_WORD = '(?:руб|тг|тенге|грн|р|rub|rur|kzt|usd|eur|uah|byn|gbp|ils)(?!\\p{L})';
const FIGURE = '\\d[\\d\\s.,]*';

/**
 * Right before money: a figure with its currency follows, after at most a "перевод", and it is not
 * bonus points or cashback ("1 000 ₸ бонусов"). A bare figure is not money: "3 новых сообщения".
 */
const BEFORE_MONEY =
  `(?=\\s+(?:перевод\\p{L}*\\s+)?(?:${CURRENCY_SIGN}\\s?${FIGURE}|${FIGURE}\\s?(?:${CURRENCY_SIGN}|${CURRENCY_WORD})))` +
  '(?!\\s+[^\\p{L}]*(?:\\p{L}{1,4}\\.?[^\\p{L}]*)?(?:бонус|балл|кешб|кэшб|cashback))';

export const CREDITED_WORDS = stems(
  [
    'credited',
    'received',
    'deposited',
    'refunded',
    'reversed',
    'reversal',
    'sent\\s+you',
    'зачислен',
    'поступ',
    'получен',
    'возврат',
    // Kazakh, said of the account or the reader: "Шотқа 5 000 ₸ түсті" (arrived), "сізге … аударды"
    // (sent you), "Сізге … төленді" (paid to you), "қайтарылды" (refunded); not "Бағасы түсті" (the
    // price dropped) or "Шотқа кэшбэк 50 ₸ түсті" (cashback beside a purchase).
    '(?:шотқа|есепшотқа|картаға|сізге)(?:(?![.!?](?:\\s|$)|кэшб|кешб|бонус|балл|cashback)[^\\n]){0,40}?(?<![\\p{L}])(?:түсті|аударды|(?<=сізге[^\\n]*)төленді)(?![\\p{L}])',
    'қайтарылды(?![\\p{L}])',
    // Said to the reader and right before the money: "Вам перевели 5 000 ₸", "Вы получили
    // перевод 5 000 ₸", "Member One перевёл вам 5000р"; not "Вы перевели", "Вы не получили", "не перевёл вам"
    // or "Вы получили кешбэк 50 ₸".
    `(?:вам\\s+(?:перев[её]л(?:[аио]|\\(а\\))?|перевед[её]н[оаы]?)|(?<!(?<![\\p{L}])не\\s+)перев[её]л(?:[аио]|\\(а\\))?\\s+вам|вы\\s+получил[аи]?)${BEFORE_MONEY}`,
  ],
  ['זוכה', 'זיכוי', 'הופקד', 'התקבל'],
  START + NOT_YET,
);

/** The side printed after a figure: "NGN5,000.00 DR", "Rs 500 CR". */
export const DEBIT_MARK = /(?<![\p{L}])DR(?![\p{L}])/u;
export const CREDIT_MARK = /(?<![\p{L}])CR(?![\p{L}])/u;

/**
 * A sentence or clause ends here. The full stop of "5000 р." or "руб." ends it
 * only when "от" does not follow; "5 000,00" is a figure.
 */
const CLAUSE_END = '\\.\\s(?!(?<=(?<![\\p{L}])(?:р|руб|коп|тг)\\.\\s)от\\s)|,\\s|[!?;]';
/**
 * "от" that names no sender: a date, the person's own card or account, "от имени", "от сегодня",
 * or a thing a fee is a share of ("комиссия 1% от суммы", "от банка") rather than a person.
 */
const NOT_A_SENDER =
  '\\s|\\d|[*•]|карт|сч[её]т|имени|сегодня|вчера|сумм|банк|перевод|операци|остатк|лимит';
/** "от <name>" later in the same clause: "Перевод 5000р от Member One" is money sent to you. */
const FROM_SENDER = `(?:(?!${CLAUSE_END}).){0,60}?(?<![\\p{L}])от\\s+(?!${NOT_A_SENDER})`;
/** What a card charge itself prints in Hebrew: the card, the amount, the currency, the place. */
const CHARGE_WORD =
  '(?:ב(?=-)|(?:ב|ל)?כרטיס|(?:ב|ל)?סך|(?:ב|ל)?ש["״]ח|(?:ב|ל)?שקל(?:ים)?|אצל|(?:ב)?בית\\s+העסק)(?![\\p{L}])';
/**
 * "… בוטלה" later in the same sentence, not "לא בוטלה": the charge named before it was cancelled.
 * Only the charge's own words may stand between: another subject ("והמנוי בוטל", "על הזמנה שבוטלה")
 * means something else was cancelled and the charge went through.
 */
const CANCELLED_LATER =
  `(?:(?![.!?](?:\\s|$))(?:[^\\p{Script=Hebrew}\\n]|${CHARGE_WORD})){0,80}?` +
  '(?<![\\p{L}])(?<!לא[\\s\\u200e\\u200f]+)[וש]?בוטל[הו]?(?![\\p{L}])';
/** A card charge, a debit or a purchase, with "the" or "and" at most in front. */
const CHARGE = '(?<![\\p{L}])[וה]?(?:עסקה|חיוב|רכישה)(?![\\p{L}])';

/** Nouns that say which way when no past tense does: "Purchase", "Покупка", "עסקה". */
export const DEBIT_WORDS = stems(
  [
    'debit(?!\\s*card)',
    'purchase',
    'payment',
    'withdraw',
    'used\\s+for',
    `списание(?!${CANCELLED_LATER_RU})`,
    `покупка(?!${CANCELLED_LATER_RU})`,
    `оплата(?!${CANCELLED_LATER_RU})`,
    'снятие',
    'выдача',
    // Kazakh: "Сатып алу" (purchase); not "Сатып алуға … жеңілдік" (an offer).
    'сатып\\s+алу(?![\\p{L}])',
    `перевод(?!${FROM_SENDER})`,
  ],
  // Whole nouns, with a one-letter prefix at most: "משיכת מזומן", "רכישה"; not "ממשיכים"
  // (continue), "משיכת יתר" (overdraft), "לרכישת" (an offer to buy) or after "ביטול" / "בגין".
  // A charge that the same sentence calls cancelled is money back (see CREDIT_WORDS).
  [
    `(?<!ביטול\\s+ה?)חיוב(?!${CANCELLED_LATER})`,
    `(?<!ביטול\\s+ה?)עסקה(?!${CANCELLED_LATER})`,
    '(?<![\\p{L}])(?<!(?:ביטול|בגין)\\s+)[בהו]?משיכ(?:ה|ת)(?![\\p{L}])(?!\\s+יתר)',
    'תשלום',
    `(?<![\\p{L}])(?<!(?:ביטול|בגין)\\s+)[בהו]?רכיש(?:ה|ת)(?![\\p{L}])(?!${CANCELLED_LATER})`,
  ],
);

/** "Credit card" names a card, not a credit. */
export const CREDIT_WORDS = stems(
  [
    'credit(?!\\s*card)',
    'deposit',
    'refund',
    'зачисление',
    'пополнение',
    // Kazakh: "Толықтыру" (top-up), "Түсім" (income); not "толықтыруды ұмытпаңыз" (a reminder).
    'толықтыру(?![\\p{L}])',
    'түсім(?![\\p{L}])',
    `перевод(?=${FROM_SENDER})`,
    // A cancelled charge is money back, like "reversed": "Отмена покупки", "Покупка … отменена".
    CANCELLATION_RU,
    `${CHARGE_RU}(?=${CANCELLED_LATER_RU})`,
  ],
  // "הועברו אליך": money sent to you; a noun-level hint, so a charge named first still wins.
  // A cancelled charge is money back, like "reversed", but only a charge: not a cancelled standing
  // order or subscription, and a cancellation fee that "חויב" names is still a debit.
  [
    'הפקדה',
    '(?<!לא\\s+)הועבר[וה]?\\s+אלי(?:י?ך|כם|כן)(?![\\p{L}])',
    '(?<![\\p{L}])(?<!(?:דמי|עמלת)\\s+)ו?ביטול\\s+ה?(?:עסקה|חיוב|רכישה)(?![\\p{L}])',
    `${CHARGE}(?=${CANCELLED_LATER})`,
    // "החזר כספי" is a refund; a bare "החזר" is also a loan's repayment.
    '(?<![\\p{L}])[וה]?החזר\\s+ה?כספי(?![\\p{L}])',
  ],
);

/** Russian and Kazakh banks' words for what the account holds or may spend. */
export const CYRILLIC_BALANCE = [
  'остаток',
  'баланс',
  'доступно',
  'лимит',
  // Kazakh, as whole words: "Қалдық" / "қалдығы" (balance), "Қолжетімді" / "Қол жетімді" (available).
  'қалды[қғ]ы?(?![\\p{L}])',
  'қол\\s?жетімді(?![\\p{L}])',
];

const BALANCE = {
  latin: [
    'bal(?:ance)?',
    'avl',
    'avail',
    'available',
    'limit',
    'lmt',
    'remaining',
    'outstanding',
    'total\\s+due',
    // French "Solde disponible"; Arabic "رصيد", also with its article: "الرصيد".
    'solde',
    '(?:ال)?رصيد',
    ...CYRILLIC_BALANCE,
    'залишок',
    'ліміт',
    // Abbreviated, only with their dot ("Бал" alone may start a payee's name), and
    // "бал." not after a figure, where it is bonus points: "Списано 100 бал.".
    'ост\\.',
    '(?<!\\d\\s?)бал\\.',
  ],
  hebrew: ['יתרה', 'יתרת', 'מסגרת'],
};

/** A figure after one of these is what the account holds or may spend: private, never stored. */
export const BALANCE_WORDS = stems(BALANCE.latin, BALANCE.hebrew);

/** A figure after one of these is what the account holds, or what the bank charged on top. */
export const NOT_PAYMENT_WORDS = stems(
  [...BALANCE.latin, 'transaction\\s+cost', 'fee', 'charges', 'комисси'],
  [...BALANCE.hebrew, 'עמלה'],
);

/** Words of a one-time code message, which is never stored. */
export const OTP_WORDS = stems(
  [
    'otp',
    'one[\\s-]time\\s+(?:password|passcode|pin|code)',
    '(?:verification|confirmation|authentication|authorization|security|auth)\\s+code',
    'passcode',
    'код',
    'пароль',
  ],
  ['קוד', 'סיסמה'],
);

/** The warning many payment messages end with: it names a code without carrying one. */
export const SHARE_WARNING =
  /(?:never|do\s+not|don['’]t|won['’]t)\s+(?:share|ask|disclose|reveal)[^.!\n]*|beware[^.!\n]*|не\s+сообщайте[^.!\n]*|никому\s+не[^.!\n]*|אין\s+למסור[^.!\n]*/giu;

/** A payment that did not go through: no money moved, whatever else the message says. */
export const FAILED_WORDS =
  /(?<![\p{L}])(?:failed|declined|unsuccessful|was\s+not\s+(?:processed|completed)|could\s+not\s+be\s+(?:processed|completed)|no\s+money\s+was\s+debited|отклонен|отказ|не\s+выполнен|не\s+прошл|недостаточно\s+средств|қабылданбады|сәтсіз|жүргізілмеді)|נדחת|לא\s+אושר|נכשל/giu;

/** A payment still to come: a reminder, a due date, an auto-debit announced. */
export const NOTICE_WORDS =
  /(?:will|shall|would|to)\s+be\s+(?:debited|credited|charged|deducted|paid)|(?<![\p{L}])(?:is\s+due|due\s+(?:on|date|by)|reminder)(?![\p{L}])|будет\s+списан|напоминани|יחויב/giu;

/** An offer, not a payment, unless the message also says money moved. */
export const PROMO_WORDS = stems(
  [
    'offers?(?![\\p{L}])',
    'apply\\s+now',
    'pre-?approved',
    'eligible',
    'valid\\s+(?:till|until|upto|up\\s+to)',
    't\\s*&\\s*c',
    'win(?![\\p{L}])',
    'cashback\\s+on',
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
