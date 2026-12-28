import {
  isSkippedSms,
  type ParsedSms,
  parseBankSms,
  type SmsReading,
  splitSmsBatch,
} from '@/modules/parsing/helpers/bank-sms.helper';

// Every message below is invented: real messages' shapes, made-up shops, people and numbers.
const RECEIVED = new Date(2026, 10, 30, 12, 0);
const TODAY = '2026-11-30';
const SHOP = 'ACME Store';
const PERSON = 'MEMBER ONE';
const TAIL = '0001';

function parsed(reading: SmsReading): ParsedSms {
  if (isSkippedSms(reading)) {
    throw new Error(`expected a payment, got ${reading.ignored}`);
  }
  return reading;
}

const read = (text: string) => parsed(parseBankSms(text, RECEIVED));

describe('parseBankSms', () => {
  describe('India', () => {
    it('reads a UPI debit with the payee as a handle', () => {
      expect(
        read(
          `Rs.450.00 debited from A/c XX${TAIL} on 29-11-26 to VPA acme.store@okbank (UPI Ref No 412345678901). Not you? Call 18001234567`,
        ),
      ).toEqual({
        amount: 450,
        currency: 'INR',
        direction: 'debit',
        date: '2026-11-29',
        merchant: 'acme store',
        cardTail: TAIL,
      });
    });

    it('reads a card spend and leaves the available balance out', () => {
      const sms = read(
        `INR 1,02,801.86 spent on Credit Card XX${TAIL} at ${SHOP} on 28-Nov-26. Avl Lmt: INR 2,00,000.00`,
      );
      expect(sms).toMatchObject({
        amount: 102801.86,
        currency: 'INR',
        direction: 'debit',
        date: '2026-11-28',
        merchant: SHOP,
        cardTail: TAIL,
      });
    });

    it('reads a credit, and a "Credit Card" alone is not one', () => {
      expect(
        read(`Rs 2,000.00 credited to A/c XX${TAIL} by VPA member.one@okbank on 30-11-26`),
      ).toMatchObject({
        amount: 2000,
        direction: 'credit',
        merchant: 'member one',
      });
      expect(
        read(
          `Your Credit Card XX${TAIL} was used for Rs 500 at ${SHOP}. Not you? Never share your OTP.`,
        ),
      ).toMatchObject({
        amount: 500,
        direction: 'debit',
        merchant: SHOP,
        date: TODAY,
      });
    });

    it.each(['NEFT', 'IMPS', 'RTGS', 'NACH', 'IMPS transfer'])(
      'takes the sender after an incoming %s, not the rail (#1640)',
      rail => {
        expect(
          read(`INR 500.00 credited to your A/c XX${TAIL} by ${rail} from ${PERSON}. Avl Bal INR 1,000.00`),
        ).toMatchObject({ amount: 500, direction: 'credit', merchant: PERSON });
      },
    );

    it('leaves the payee empty when the rail is all the message names', () => {
      expect(read(`INR 500.00 credited to your A/c XX${TAIL} by NEFT`)).toMatchObject({
        merchant: null,
      });
    });
  });

  describe('Israel', () => {
    it('reads a Hebrew card charge with a day and month only', () => {
      expect(
        read(`בוצעה עסקה בכרטיס המסתיים ב-${TAIL} בסך 45.90 ש"ח ב-${SHOP} בתאריך 27/11`),
      ).toEqual({
        amount: 45.9,
        currency: 'ILS',
        direction: 'debit',
        date: '2026-11-27',
        merchant: SHOP,
        cardTail: TAIL,
      });
    });

    it('reads a refund with the shekel sign', () => {
      expect(read(`זיכוי בסך ₪120.00 בכרטיס ${TAIL}`)).toMatchObject({
        amount: 120,
        currency: 'ILS',
        direction: 'credit',
        cardTail: TAIL,
      });
    });

    it.each([
      [`רכישה בסך 150.00 ש"ח בכרטיס ${TAIL}`, 'debit'],
      [`משיכת מזומן בסך 500 ₪ בכרטיס ${TAIL}`, 'debit'],
      [`הועברו אליך 200 ₪ מ-${PERSON} בביט`, 'credit'],
      [`הועבר אלייך 200 ₪ מ-${PERSON}`, 'credit'],
    ])('reads which way money went from a purchase, a withdrawal or money sent to you: %s (#1638)', (text, direction) => {
      expect(read(text)).toMatchObject({ currency: 'ILS', direction });
    });

    it.each([
      `ביטול עסקה בכרטיס ${TAIL} בסך 120.00 ש"ח ב-${SHOP}`,
      `עסקה בכרטיס ${TAIL} בסך 120.00 ש"ח ב-${SHOP} בוטלה`,
      `ביטול רכישה בסך 120.00 ש"ח בכרטיס ${TAIL} ב-${SHOP}`,
    ])('reads a cancelled card charge as money back, the payee without the cancellation: %s (#1650)', text => {
      expect(read(text)).toMatchObject({ amount: 120, currency: 'ILS', direction: 'credit', merchant: SHOP });
    });

    it('keeps "לא" out of the payee when a direction mark stands before "בוטלה" (#1650)', () => {
      for (const text of [`עסקה בסך 120 ₪ ב-${SHOP} \u200fלא בוטלה`, `עסקה בסך 120 ₪ ב-${SHOP} לא\u200f בוטלה`]) {
        expect(read(text)).toMatchObject({ direction: 'debit', merchant: SHOP });
      }
    });

    it('reads a refund as money back (#1650)', () => {
      expect(read(`החזר כספי בסך 120.00 ש"ח לכרטיס ${TAIL}`)).toMatchObject({
        amount: 120,
        currency: 'ILS',
        direction: 'credit',
      });
    });

    it.each([
      `עסקה בכרטיס ${TAIL} בסך 120.00 ש"ח ב-${SHOP} שבוטלה זוכתה`,
      `ביטול העסקה בכרטיס ${TAIL} בסך 120.00 ש"ח ב-${SHOP}`,
    ])('reads a cancellation with a Hebrew prefix or article as money back: %s', text => {
      expect(read(text)).toMatchObject({ direction: 'credit', merchant: SHOP });
    });

    it('reads a refund with its article as money back', () => {
      expect(read(`ההחזר הכספי בסך 120 ש"ח הועבר לחשבונך`)).toMatchObject({ direction: 'credit' });
    });

    it.each([
      [`דמי ביטול בסך 50 ₪ חויבו בכרטיס ${TAIL}`, 'debit'],
      [`עמלת ביטול עסקה בסך 50 ₪ חויבה`, 'debit'],
      [`העסקה בסך 120 ש"ח ב-${SHOP} לא בוטלה`, 'debit'],
      [`הוראת הקבע לטובת ${SHOP} בסך 200 ₪ בוטלה לבקשתך`, null],
      [`המנוי ל-${SHOP} בסך 49.90 ₪ בוטל`, null],
      [`החזר הלוואה בסך 500 ₪`, null],
      [`רכישה בסך 150 ₪ בכרטיס ${TAIL} ב-${SHOP} והמנוי בוטל`, 'debit'],
      [`רכישה בסך 150 ₪ בכרטיס ${TAIL} ב-${SHOP} (המשלוח בוטל)`, 'debit'],
      [`חיוב בסך 40 ₪ בכרטיס ${TAIL} ב-${SHOP} על הזמנה שבוטלה`, 'debit'],
    ])('reads no money back from a cancellation fee, a charge not cancelled, a cancelled standing order or a loan repayment: %s', (text, direction) => {
      expect(read(text).direction).toBe(direction);
    });

    it('still drops an offer that names a cancellation', () => {
      expect(parseBankSms(`מבצע! ביטול דמי כרטיס, חסכון של 15 ₪ בחודש`, RECEIVED)).toEqual({ ignored: 'promo' });
    });

    it.each([
      [`שים לב, חשבונך נמצא במשיכת יתר של 1,200 ₪`, null],
      [`ממשיכים! הפקדה בסך 300 ₪ לחשבונך`, 'credit'],
      [`עסקה בסך 150 ₪ ב-${SHOP} בכרטיס ${TAIL}. קאשבק של 15 ₪ הועבר אליך`, 'debit'],
      [`העברה בסך 200 ₪ ל-${PERSON}. הכסף הועבר אליו`, null],
      [`הכסף לא הועבר אליך, 200 ₪`, null],
      [`הטבה לרכישת כרטיסים ב-49 ₪ בלבד`, null],
    ])('reads no new direction from an overdraft, "continue", cashback, someone else, a refusal or an offer: %s', (text, direction) => {
      const reading = parseBankSms(text, RECEIVED);
      expect('direction' in reading ? reading.direction : null).toBe(direction);
    });

    it('still reads money sent from the account as a debit', () => {
      expect(read(`העברה בסך 200 ₪ ל-${PERSON} בוצעה, חויב חשבונך`)).toMatchObject({ direction: 'debit' });
    });
  });

  describe('Africa', () => {
    it('reads a mobile-money transfer and skips the balance and the cost', () => {
      expect(
        read(
          `QAB1CD2EF3 Confirmed. Ksh1,250.00 sent to ${PERSON} 0712345678 on 30/11/26 at 10:15 AM. New WALLET balance is Ksh3,400.00. Transaction cost, Ksh13.00.`,
        ),
      ).toEqual({
        amount: 1250,
        currency: 'KES',
        direction: 'debit',
        date: TODAY,
        merchant: PERSON,
        cardTail: null,
      });
    });

    it('reads money received from a person', () => {
      expect(
        read(
          `QAB1CD2EF4 Confirmed. You have received Ksh500.00 from ${PERSON} 0712345678 on 29/11/26`,
        ),
      ).toMatchObject({
        amount: 500,
        direction: 'credit',
        merchant: PERSON,
        date: '2026-11-29',
      });
    });

    it('reads a naira debit alert', () => {
      expect(
        read(
          `Acct: ******${TAIL}\nAmt: NGN5,000.00 DR\nDesc: POS ${SHOP}\nDate: 30-11-2026\nBal: NGN45,000.00`,
        ),
      ).toMatchObject({
        amount: 5000,
        currency: 'NGN',
        cardTail: TAIL,
        date: TODAY,
      });
    });

    it('reads a rand amount glued to its "R"', () => {
      expect(read(`Purchase of R250.50 at ${SHOP} with card ${TAIL}`)).toMatchObject({
        amount: 250.5,
        currency: 'ZAR',
        direction: 'debit',
        merchant: SHOP,
      });
    });
  });

  describe('Russian and Kazakh', () => {
    it('reads a purchase with spaced thousands and the payee after the amount', () => {
      expect(read(`Покупка 1 250,00 ₸ ${SHOP}. Карта *${TAIL}. Доступно 98 750,00 ₸`)).toEqual({
        amount: 1250,
        currency: 'KZT',
        direction: 'debit',
        date: TODAY,
        merchant: SHOP,
        cardTail: TAIL,
      });
    });

    it('reads a top-up', () => {
      expect(read(`Зачисление 15 000 тг от ${PERSON}. Баланс 20 000 тг`)).toMatchObject({
        amount: 15000,
        currency: 'KZT',
        direction: 'credit',
        merchant: PERSON,
      });
    });

    it.each([
      `${PERSON} перевёл вам 5 000 ₸`,
      `${PERSON} перевела вам 5000р`,
      `Вам перевёл 5000р ${PERSON}`,
      'Вам переведено 5000р',
      `${PERSON} перевел(а) Вам 5 000 ₽. Сообщение: за обед`,
      `Вам перевёл(а) 5000р ${PERSON}`,
    ])('reads money a person sent you, in the singular and with "ё", as money in: %s (#1670)', text => {
      expect(read(text)).toMatchObject({ amount: 5000, direction: 'credit' });
    });

    it.each([`${PERSON} не перевёл вам 5000р`, `Вы перевели 5000р ${PERSON}`])(
      'reads no money in when nothing was sent to you: %s',
      text => {
        expect(read(text).direction).not.toBe('credit');
      },
    );

    it('reads roubles written "р", glued to the figure or after it, and leaves the balance out (#1600)', () => {
      expect(read(`Покупка 350р ${SHOP}. Карта *${TAIL}. Баланс: 1234.56р`)).toEqual({
        amount: 350,
        currency: 'RUB',
        direction: 'debit',
        date: TODAY,
        merchant: SHOP,
        cardTail: TAIL,
      });
      expect(read(`Оплата 1 250,50 р ${SHOP}`)).toMatchObject({ amount: 1250.5, currency: 'RUB', merchant: SHOP });
    });

    it('reads no roubles from a Ukrainian year, a district or an account written with "р"', () => {
      expect(read(`Кредитний ліміт до 2027 р. Списано 150,00 UAH ${SHOP}`)).toMatchObject({
        amount: 150,
        currency: 'UAH',
      });
      expect(read(`Нагадуємо: до 15 грудня 2026 р. сплатіть кредит 500 грн`)).toMatchObject({
        amount: 500,
        currency: 'UAH',
      });
      expect(read(`Оплата 12 р-н ${SHOP} 100.00 RUB`)).toMatchObject({ amount: 100, currency: 'RUB' });
      expect(read(`Зачисление 5000р на р/с от ${PERSON}`)).toMatchObject({ amount: 5000, currency: 'RUB' });
    });

    it.each([
      `Отмена покупки 350р ${SHOP}. Баланс 1200р`,
      `Покупка 350р ${SHOP} отменена. Баланс 1200р`,
      `Отмена операции: покупка 350р ${SHOP}`,
      `Операция отменена: покупка 350р ${SHOP}`,
      `Отмена оплаты 350.00 RUB ${SHOP}. Карта *${TAIL}`,
    ])('reads a cancelled card charge as money back, the payee without the cancellation: %s (#1667)', text => {
      expect(read(text)).toMatchObject({ amount: 350, currency: 'RUB', direction: 'credit', merchant: SHOP });
    });

    it.each([
      'Отмена списания 350р. Баланс 1200р',
      `Списание 350р ${SHOP} отменено`,
      'Отменено списание 350р',
      'Отмена операции списания 350р',
      `Покупка 350р ${SHOP} была отменена`,
      `Отмена: покупка 350р ${SHOP}`,
    ])('reads a cancelled debit in other words as money back: %s (#1667)', text => {
      expect(read(text)).toMatchObject({ amount: 350, direction: 'credit' });
    });

    it('names no payee when the cancellation follows the amount', () => {
      expect(read('Списание 350р отменено').merchant).toBeNull();
    });

    it('skips a payment cancelled for lack of money', () => {
      expect(parseBankSms(`Платёж 5000р ${PERSON} отменён: недостаточно средств`, RECEIVED)).toEqual({
        ignored: 'failed',
      });
    });

    it.each([
      [`Покупка 350р ${SHOP} не отменена`, 'debit'],
      [`Покупка 350р ${SHOP}. Отмена возможна в течение 1 часа`, 'debit'],
      [`Оплата 350р ${SHOP}, подписка отменена`, 'debit'],
      [`Покупка 350р ${SHOP} подписка отменена`, 'debit'],
      [`Покупка 350р ${SHOP} заказ №12345 отменен`, 'debit'],
      [`Покупка 350р ${SHOP} не была отменена`, 'debit'],
      [`Отмена покупки 350р ${SHOP} невозможна`, null],
      [`Отмена автоплатежа 500р ${SHOP}`, null],
    ])('reads no money back from a charge not cancelled, an offer to cancel or another cancelled thing: %s', (text, direction) => {
      expect(read(text).direction).toBe(direction);
    });

    it.each([
      [`Сатып алу 5 000 ₸ ${SHOP}`, 'debit'],
      [`Сіз ${PERSON}-ге 5 000 ₸ аудардыңыз`, 'debit'],
      ['Толықтыру 5 000 ₸', 'credit'],
      [`Түсім 5 000 ₸ ${PERSON}`, 'credit'],
      ['Шотқа 5 000 ₸ түсті', 'credit'],
      [`${PERSON} сізге 5 000 ₸ аударды`, 'credit'],
      [`Сізге ${PERSON} 5000.00 KZT аударды`, 'credit'],
      [`Сатып алу 5 000 ₸ ${SHOP} қайтарылды`, 'credit'],
      // A cashback line beside a purchase says nothing of the purchase; money paid to the reader is in.
      [`Сатып алу. 5 000 ₸ ${SHOP}. Шотқа кэшбэк 50 ₸ түсті`, 'debit'],
      ['Сізге 5 000 ₸ жалақы төленді', 'credit'],
      ['Коммуналдық қызмет 5 000 ₸ төленді', 'debit'],
    ])('reads which way money went from a Kazakh-language SMS: %s (#1674)', (text, direction) => {
      expect(read(text)).toMatchObject({ amount: 5000, currency: 'KZT', direction });
    });

    it('takes no Kazakh verb as the payee', () => {
      expect(read('Шотқа 5 000 ₸ түсті').merchant).toBeNull();
      expect(read(`${PERSON} сізге 5 000 ₸ аударды`).merchant).toBeNull();
    });

    it.each([
      'Бағасы түсті! ACME phone 5 000 ₸',
      'Сатып алуға 10% жеңілдік! 5 000 ₸',
      'Шотты толықтыруды ұмытпаңыз: 5 000 ₸',
      'Келесі төлем: 25.12, 5 000 ₸',
    ])('reads no direction from a Kazakh offer, reminder or notice: %s', text => {
      const reading = parseBankSms(text, RECEIVED);
      expect('direction' in reading ? reading.direction : null).toBeNull();
    });

    it.each(['Сатып алу қабылданбады: 5 000 ₸', 'Төлем жүргізілмеді: 5 000 ₸', 'Сатып алу 5 000 ₸ сәтсіз'])(
      'skips a refused Kazakh payment: %s',
      text => {
        expect(parseBankSms(text, RECEIVED)).toEqual({ ignored: 'failed' });
      },
    );

    it('reads the old rouble code RUR as roubles', () => {
      expect(read(`Покупка 350.00 RUR ${SHOP}`)).toMatchObject({ amount: 350, currency: 'RUB', merchant: SHOP });
    });

    it.each([
      `Перевод 5000р от ${PERSON}. Баланс: 12000р`,
      `СЧЁТ${TAIL} 10:15 Перевод 5 000,00 RUB от ${PERSON}. Баланс: 12000р`,
      `Перевод 5000.00р от ${PERSON}`,
      `Перевод от ${PERSON} 5000р. Баланс: 12000р`,
      `Перевод 5000 р. от ${PERSON}. Баланс: 12000 р.`,
      `Перевод 5000 руб. от ${PERSON}`,
    ])('reads a transfer from someone as money in: %s (#1648)', text => {
      expect(read(text)).toMatchObject({ amount: 5000, currency: 'RUB', direction: 'credit' });
    });

    it.each([
      `Перевод 5000р ${PERSON}. Баланс: 12000р`,
      `Перевод 5000р на карту *${TAIL}. Баланс: 12000р`,
      `Перевод 5000р от 20.12.2026 на карту *${TAIL}`,
      `Перевод 5000р. Баланс 1200р от банка`,
      `Перевод 5000р ${PERSON}, комиссия 1% от суммы`,
      `Перевод 5000р на карту *${TAIL} от карты *5678`,
      `Перевод 5000р на счёт ${PERSON} от имени ACME STORE`,
      `Перевод 5000р от  20.12.2026 на карту *${TAIL}`,
      `Перевод 5000р ${PERSON} Комиссия 1% от суммы`,
      `Перевод 5000р на карту *${TAIL} Комиссия 0р от банка`,
      `Перевод 5000р клиенту ACME Комиссия от операции 10р`,
    ])('still reads a transfer to someone, or "от" in another sentence or before a date, as money out: %s', text => {
      expect(read(text)).toMatchObject({ amount: 5000, currency: 'RUB', direction: 'debit' });
    });
  });

  describe('a balance right after the payee (#1602)', () => {
    it.each([
      `Покупка 350 руб ${SHOP} Баланс: 1234.56 руб`,
      `Покупка 350 руб ${SHOP} Остаток 1000 руб`,
      `Покупка 350 руб ${SHOP} Лимит 50000 руб`,
      `Покупка 350 руб ${SHOP} Доступный остаток 1234.56 руб`,
      `Покупка 350 руб ${SHOP} Кредитный лимит 50000 руб`,
    ])('ends the payee before the balance and pays the first figure: %s', text => {
      expect(read(text)).toMatchObject({ amount: 350, currency: 'RUB', merchant: SHOP });
    });

    it('ends a Kazakh payee before Доступно', () => {
      expect(read(`Покупка 1 250,00 ₸ ${SHOP} Доступно 98 750,00 ₸`)).toMatchObject({
        amount: 1250,
        currency: 'KZT',
        merchant: SHOP,
      });
    });
  });

  describe('a balance named before the payment (#1604)', () => {
    it.each([
      ['Залишок 900.00 грн. Списання 100.00 грн', 100, 'UAH'],
      ['Ліміт 5000 грн. Покупка 100 грн', 100, 'UAH'],
      ['Ост. 1234.56 руб. Покупка 350 руб', 350, 'RUB'],
      ['Бал. 900.00UAH. Сплата 100.00UAH', 100, 'UAH'],
    ])('pays the figure after the balance: %s', (text, amount, currency) => {
      expect(read(`${text} ${SHOP}`)).toMatchObject({ amount, currency, merchant: SHOP });
    });

    it.each([
      ['Списано 100 бал. Покупка 350 руб', 350, 'RUB'],
      ['Возврат остатка средств 1500 руб от', 1500, 'RUB'],
      ['Оплата дост. 350 руб', 350, 'RUB'],
    ])('still pays a figure after bonus points, a remainder or a delivery: %s', (text, amount, currency) => {
      expect(read(`${text} ${SHOP}`)).toMatchObject({ amount, currency });
    });

    it.each([
      [`Кредитный лимит до 2027 г. Списано 150,00 RUB ${SHOP}`, 150, 'RUB'],
      [`Avl. Bal. INR 1,000.00 for card XX${TAIL}. INR 500.00 debited to ${SHOP}`, 500, 'INR'],
      [`Avl. Bal. is INR 5,000.00 after debit of INR 500.00 at ${SHOP}`, 500, 'INR'],
      [`Avl. Lmt. on card INR 50,000.00. Spent INR 500.00 at ${SHOP}`, 500, 'INR'],
    ])('looks for a balance word in the payment\'s own sentence only: %s', (text, amount, currency) => {
      expect(read(text)).toMatchObject({ amount, currency });
    });

    it.each([
      `Қалдық: 12 000 ₸. Покупка 5 000 ₸ ${SHOP}`,
      `Карта *${TAIL}. Қолжетімді: 12 000 ₸. Покупка 5 000 ₸ ${SHOP}`,
      `Покупка 5 000 ₸ ${SHOP} Қалдық 12 000 ₸`,
      `Шот қалдығы: 12 000 ₸. Покупка 5 000 ₸ ${SHOP}`,
      `Қол жетімді: 12 000 ₸. Покупка 5 000 ₸ ${SHOP}`,
    ])('leaves out a balance the Kazakh way, "Қалдық" or "Қолжетімді": %s (#1672)', text => {
      expect(read(text)).toMatchObject({ amount: 5000, currency: 'KZT', merchant: SHOP });
    });

    it('keeps a payee whose name only starts like the balance word', () => {
      expect(read('Покупка 5 000 ₸ Қалдықсыз Маркет').merchant).toBe('Қалдықсыз Маркет');
    });

    it('still reads a word that only starts like an abbreviation as part of the payee', () => {
      expect(read(`Покупка 350 руб Бал Маскарад`)).toMatchObject({ amount: 350, merchant: 'Бал Маскарад' });
    });
  });

  describe('a result word right after the payee (#1652)', () => {
    it.each([
      `Refund of INR 350.00 from ${SHOP} credited to a/c XX${TAIL}`,
      `Purchase of USD 12.00 at ${SHOP} reversed. Avl bal USD 100.00`,
      `USD 12.00 spent at ${SHOP} debited from card ${TAIL}`,
      `Payment of USD 12.00 to ${SHOP} successful. Ref 123456`,
      `Payment of USD 12.00 to ${SHOP} completed`,
      `Txn of USD 12.00 at ${SHOP} approved`,
      `Rs 500.00 paid to ${SHOP} successfully`,
      `USD 12.00 at ${SHOP} charged to card ${TAIL}`,
      `USD 12.00 at ${SHOP} authorised on card ${TAIL}`,
      `USD 40.00 to ${SHOP} refunded`,
      `Payment of USD 12.00 to ${SHOP} completed successfully`,
    ])('keeps the result out of the payee: %s', text => {
      expect(read(text).merchant).toBe(SHOP);
    });

    it.each([
      ['Rs 500.00 paid to Approved Motors via UPI', 'Approved Motors'],
      ['Rs 500.00 paid to Pre Approved Motors via UPI', 'Pre Approved Motors'],
      ['Rs 500.00 paid to Pre Approved for Kids', 'Pre Approved'],
      ['Rs 500.00 paid to ACME Store Completed and Sons Ltd', 'ACME Store Completed and Sons Ltd'],
      ['USD 12.00 spent at ACME Completed Homes on card 0001', 'ACME Completed Homes'],
    ])('keeps a result word that is part of the payee\'s name: %s', (text, merchant) => {
      expect(read(text).merchant).toBe(merchant);
    });
  });

  describe('the account named right after the payee (#1654)', () => {
    it.each([
      [`Rs 500.00 received from ${SHOP} in your a/c XX${TAIL}`, SHOP],
      [`Payment of Rs 500.00 from ${SHOP} received in a/c XX${TAIL}`, SHOP],
      [`Rs 500.00 received from ${PERSON} into A/c XX${TAIL} on 20-12-26`, PERSON],
      [`You have received Rs 500.00 from ${PERSON} in your account XX${TAIL}`, PERSON],
      [`Rs 500.00 received from ${SHOP} in your Savings Account XX${TAIL}`, SHOP],
      [`£50.00 received from ${PERSON} into your Current Account`, PERSON],
      [`You received $50.00 from ${PERSON} in your Checking account ending ${TAIL}`, PERSON],
    ])('keeps the other side and leaves the account out: %s', (text, merchant) => {
      expect(read(text).merchant).toBe(merchant);
    });

    it.each([
      'Rs 500.00 debited from NRE Account XX0001',
      'Rs 500.00 debited from Savings Bank A/c XX0001',
      'Rs 500.00 debited from Joint Account XX0001 on 29-11-26.',
    ])('still names no payee when the account is the person\'s own: %s', text => {
      expect(read(text).merchant).toBeNull();
    });

    it('keeps a payee whose name has "account" inside a longer word', () => {
      expect(read(`Rs 500.00 paid to ACME Accounting Ltd via UPI`).merchant).toBe('ACME Accounting Ltd');
    });
  });

  describe('what is not a payment', () => {
    it.each([
      [
        'an English code',
        'OTP for txn of Rs 500.00 at ACME Store on card XX0001 is 482913. Valid for 5 mins.',
      ],
      ['a code first', '482913 is your one-time password. Do not share it with anyone.'],
      ['a Russian code', 'Код подтверждения: 4829. Никому не сообщайте его.'],
      ['a Hebrew code', 'קוד אימות: 482913'],
    ])('drops %s', (_label, text) => {
      expect(parseBankSms(text, RECEIVED)).toEqual({ ignored: 'otp' });
    });

    it('does not take the share warning of a payment for a code', () => {
      expect(
        read('Rs 1234 debited from A/c XX0001. Never share your OTP or PIN with anyone.'),
      ).toMatchObject({ amount: 1234, direction: 'debit' });
    });

    it('keeps a payment that names a code without carrying one', () => {
      expect(read(`Rs 500.00 debited via OTP from *${TAIL} at ${SHOP}`)).toMatchObject({
        amount: 500,
        cardTail: TAIL,
      });
    });

    it('drops an offer', () => {
      expect(parseBankSms('Get a pre-approved loan of Rs 5,00,000. Apply now!', RECEIVED)).toEqual({
        ignored: 'promo',
      });
    });

    it('drops a balance-only message and one with no amount', () => {
      expect(
        parseBankSms('Your a/c XX0001 balance is Rs 10,000.00 as on 30-11-26', RECEIVED),
      ).toEqual({
        ignored: 'no_amount',
      });
      expect(parseBankSms('Your card has been blocked. Call us.', RECEIVED)).toEqual({
        ignored: 'no_amount',
      });
    });
  });

  describe('figures that are not money', () => {
    it('does not read a time, a date or a reference as the amount', () => {
      expect(read('Spent 12.50 at ACME Store 30.11.26 14:05 ref 123456789012')).toMatchObject({
        amount: 12.5,
        currency: null,
        date: TODAY,
      });
    });

    it('takes the message day for a date in the future', () => {
      expect(read('Rs 100.00 debited on 15-12-26')).toMatchObject({
        date: TODAY,
      });
    });

    it('takes the amount charged, not its conversion, from a payment abroad', () => {
      expect(read(`Spent USD 12.00 (ILS 44.50) at ${SHOP} with card ${TAIL}`)).toMatchObject({
        amount: 12,
        currency: 'USD',
        merchant: SHOP,
      });
    });

    it('reads a long paste quickly', () => {
      const long = `${'Rs 1,000.00 x '.repeat(300)}debited`;
      const started = Date.now();
      expect(read(long)).toMatchObject({ amount: 1000, direction: 'debit' });
      expect(Date.now() - started).toBeLessThan(500);
    });

    it('leaves the direction open when the message gives none', () => {
      expect(read(`Card *${TAIL}: 45.90 ILS ${SHOP}`)).toMatchObject({
        amount: 45.9,
        currency: 'ILS',
        direction: null,
        merchant: SHOP,
        cardTail: TAIL,
      });
    });
  });
});

describe('parseBankSms on harder shapes', () => {
  const skipped = (text: string) => parseBankSms(text, RECEIVED);

  it.each([
    'Get Rs 500 cashback on your next purchase above Rs 2,000 with ACME Card. Offer valid till 31-12-26. T&C apply.',
    'Pre-approved personal loan of Rs 5,00,000 can be credited to your account instantly. Apply now!',
    'Flat Rs 100 off on payment of your electricity bill via UPI. Offer valid till 31-12-26.',
  ])('drops an offer that names a payment: %s', text => {
    expect(skipped(text)).toEqual({ ignored: 'promo' });
  });

  it.each([
    'Код для подтверждения покупки 500 ₽ в ACME: 4829',
    'קוד האימות לעסקה בסך 45.90 ש"ח ב-ACME Store הוא 482913',
    'Your authentication code for the purchase of USD 12.00 at ACME Store is 482913.',
    'Confirmation code 482913 for payment of Rs 500.00 to ACME Store.',
    'OTP 482 913 for txn of Rs 500.00 at ACME Store.',
    'OTP for Rs 500.00 at ACME Store has been sent to your registered mobile: 482913',
  ])('drops a one-time code however it is worded: %s', text => {
    expect(skipped(text)).toEqual({ ignored: 'otp' });
  });

  it.each([
    'Rs 500.00 debited from A/c XX0001 on 29-11-26 to VPA acme@okbank. Not you? Call 1800-123-456. ACME Bank never asks for OTP.',
    'Rs 500.00 spent on ACME Card XX0001 at ACME Store. To block, SMS BLOCK 0001 to 5676791. Beware of calls asking for OTP.',
    'Rs 500.00 spent on card XX0001 at ACME Store using OTP. Txn ID 48291.',
    'Rs 500.00 debited from A/c XX0001 at ACME Store. Ref 4829. Never share your OTP with anyone.',
    // Only the noun says which way: the code word sits in the warning, which is not read.
    'Purchase of Rs 500.00 at ACME Store on card XX0001. Ref 4829. Never share your OTP.',
    'Rs 500.00 debited from A/c XX0001 at ACME Store. Get 5% cashback on your next purchase, offer valid till 31-12-26.',
  ])('keeps a payment that mentions a code and has other numbers: %s', text => {
    expect(read(text)).toMatchObject({ amount: 500, direction: 'debit' });
  });

  it.each([
    ['Purchase reversal: Rs 500.00 credited to card XX0001 on 29-11-26.', 'credit'],
    ['Payment of Rs 5,000.00 received towards your ACME Credit Card XX0001.', 'credit'],
    ['Payment of Ksh500.00 received from MEMBER ONE 0712345678 on 29/11/26.', 'credit'],
    ['MEMBER ONE has sent you UGX 50,000 on 29/11/26.', 'credit'],
    ['בוצעה עסקה בכרטיס 0001: זיכוי בסך 45.90 ש"ח', 'credit'],
    ['Acct: ******0001\nAmt: NGN5,000.00 CR\nDesc: Transfer from MEMBER ONE', 'credit'],
    ['Acct: ******0001\nAmt: NGN5,000.00 DR\nDesc: POS ACME Store', 'debit'],
  ])('reads the direction of %s', (text, direction) => {
    expect(read(text).direction).toBe(direction);
  });

  it.each([
    ['Sent Rs.500.00 From ACME Bank A/C *0001 To MEMBER ONE On 29/11/26', PERSON],
    ['Rs 500.00 debited from Savings Account XX0001 on 29-11-26.', null],
    ['Acct: ******0001\nAmt: NGN5,000.00 DR\nDesc: POS ACME Store', SHOP],
    ['Покупка: 1 250,00 KZT. ACME Store. Карта *0001.', SHOP],
    ['INR 500.00 debited. Info: UPI/412345678901/ACME STORE', 'ACME STORE'],
    ['Rs 2,000.00 credited to ACME Wallet from MEMBER ONE on 29-11-26', PERSON],
  ])('reads the payee of %s', (text, merchant) => {
    expect(read(text).merchant).toBe(merchant);
  });

  it.each([
    'EMI of Rs 5,000.00 will be debited from A/c XX0001 on 05-12-26.',
    'Reminder: your ACME Card bill of Rs 2,000.00 is due on 05-12-26.',
    'Напоминание: 15 000 тг будет списано 05.12 за ACME Store',
  ])('drops a payment still to come: %s', text => {
    expect(skipped(text)).toEqual({ ignored: 'notice' });
  });

  it.each([
    'Your payment of Rs 900.00 to ACME Store has failed. No money was debited.',
    'Transaction declined: USD 45.00 at ACME Store, card XX0003',
    'Покупка 1 250,00 ₸ ACME Store отклонена: недостаточно средств',
    'עסקה בסך 45.90 ש"ח ב-ACME Store נדחתה',
  ])('drops a payment that did not go through: %s', text => {
    expect(skipped(text)).toEqual({ ignored: 'failed' });
  });

  it('refuses an amount no money column holds', () => {
    expect(skipped(`Rs 1${',000'.repeat(120)}.00 debited`)).toEqual({ ignored: 'no_amount' });
    expect(skipped('Rs 12,345,678,901,234.00 debited')).toEqual({ ignored: 'no_amount' });
  });

  it.each([
    ['Purchase of KWD 12.500 at ACME Store', 12.5, 'KWD'],
    ['Ref R48291. Purchase of R250.50 at ACME Store', 250.5, 'ZAR'],
    ['Spent 12.50 at ACME Store. Please try 2 times.', 12.5, null],
    ['Rs 500 100 points earned. Spent at ACME Store', 500, 'INR'],
    ['Spent A$12.00 at ACME Store', 12, 'AUD'],
  ])('reads the amount of %s', (text, amount, currency) => {
    expect(read(text)).toMatchObject({ amount, currency });
  });

  it.each([
    ['a time before the currency', 'Card *0001 29/11 14:05 USD 12.50 ACME Store', 12.5],
    ['a date before the currency', 'On 29-11-2026 INR 500.00 debited from A/c XX0001', 500],
    [
      'a reference before the currency',
      'UPI Ref 412345678901 INR 500.00 debited from A/c XX0001',
      500,
    ],
  ])('does not take %s for money', (_label, text, amount) => {
    expect(read(text).amount).toBe(amount);
  });
});

describe('parseBankSms on shapes measured against real-shaped corpora', () => {
  it('names the payee a debit credits after a semicolon', () => {
    expect(
      read(
        `Example Bank Acct XX${TAIL} debited for Rs 756.03 on 04/06/2024; ${SHOP} credited. UPI:123456789012. Call 18001234567 for dispute.`,
      ),
    ).toMatchObject({ amount: 756.03, direction: 'debit', merchant: SHOP });
  });

  it('never takes a joining word for the payee', () => {
    expect(
      read(`Example Bank Acct XX${TAIL} debited for Rs 150.00 on 23/04/2024.`).merchant,
    ).toBeNull();
  });

  it.each([
    [
      `Confirmed. GHS663.00 sent to 0201234567 - ${PERSON} on 2025-12-29 at 07:37:19. Your Example Cash balance is GHS775.67.`,
      PERSON,
    ],
    [
      `Confirmed. You have transferred GHS1521.00 to EXAMPLE BANK ACCOUNT - 4050234567890 - ${PERSON} on 2026-02-15 at 23:11:25.`,
      PERSON,
    ],
  ])('reads the name after a phone or account number: %s', (text, merchant) => {
    expect(read(text).merchant).toBe(merchant);
  });

  it('reads "bought" as money that left', () => {
    expect(
      read(
        'Confirmed. You bought GHS86.02 of airtime for 0201234567 on 2026-02-28 at 04:57:00. Your Example Cash balance is GHS873.37.',
      ),
    ).toMatchObject({ amount: 86.02, direction: 'debit', merchant: null });
  });

  it('keeps a balance a balance when a date and time stand between', () => {
    expect(
      parseBankSms(
        'Confirmed. Your Example Cash balance as of 2025-10-09 05:50:37 is GHS970.19.',
        RECEIVED,
      ),
    ).toEqual({ ignored: 'no_amount' });
  });
});

describe('splitSmsBatch', () => {
  it('splits a paste on blank lines and keeps multi-line messages whole', () => {
    const one = 'Acct: ******0001\nAmt: NGN5,000.00 DR';
    const two = 'Rs.450.00 debited from A/c XX0001';
    expect(splitSmsBatch(`${one}\n\n  \n${two}\n`)).toEqual([one, two]);
  });
});
