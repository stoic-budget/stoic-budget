import { isSkippedSms, type ParsedSms, parseBankSms, type SmsReading } from '@/modules/parsing/helpers/bank-sms.helper';

// Every message below is invented: real messages' shapes, made-up shops, people and numbers.
const RECEIVED = new Date(2026, 10, 30, 12, 0);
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

describe('parseBankSms, the second person', () => {
  describe('money sent to you, said in the second person (#1646)', () => {
    it.each([
      `Вам перевели 5 000 ₸ от ${PERSON}`,
      `Вы получили 5 000 ₸ от ${PERSON}`,
      `Вы получили перевод 5 000 ₸ от ${PERSON}`,
      `Вам переведено 5 000 ₸ от ${PERSON}`,
    ])('reads a credit from the sender: %s', text => {
      expect(read(text)).toMatchObject({ amount: 5000, currency: 'KZT', direction: 'credit', merchant: PERSON });
    });

    it.each([
      `Вы перевели 5 000 ₸ ${PERSON}`,
      `Вам будут переведены 5 000 ₸ от ${PERSON}`,
      `Вы не получили 5 000 ₸ от ${PERSON}`,
      `Покупка 5 000 ₸ ${SHOP}. Вы получили кешбэк 50 ₸`,
      `Покупка 2 300 RUB ${SHOP}. Карта *${TAIL}. Вам перевели кэшбэк 23 RUB`,
      `Покупка 5 000 ₸ ${SHOP}. Если вы получили это сообщение по ошибке, позвоните нам`,
    ])('reads no credit when the money went out, is still to come or did not come: %s', text => {
      const reading = parseBankSms(text, RECEIVED);
      expect('direction' in reading ? reading.direction : null).not.toBe('credit');
    });
  });

  describe('a code or an offer said to the reader (#1646)', () => {
    it.each([
      [`Вы получили код 4821 для оплаты 12 000 ₸ в ${SHOP}. Никому не сообщайте`, 'otp'],
      [`Вы получили 1 000 ₸ бонусов! Акция до 31.12, подробнее в приложении`, 'promo'],
    ])('is still skipped: %s', (text, ignored) => {
      expect(parseBankSms(text, RECEIVED)).toEqual({ ignored });
    });
  });

  describe('a figure that is not money after "Вы получили" (#1646)', () => {
    it.each([
      `Вы получили 3 новых сообщения. Покупка 5 000 ₸ ${SHOP}`,
      `Вы получили 10% скидку. Покупка 5 000 ₸ ${SHOP}`,
      `Покупка 5 000 ₸ ${SHOP} Вы получили 3 сообщения`,
    ])('does not turn a purchase into a credit: %s', text => {
      const reading = parseBankSms(text, RECEIVED);
      expect('direction' in reading ? reading.direction : null).not.toBe('credit');
    });

    it.each([
      [`Вы получили 5 000 тг от ${PERSON}`, 'KZT'],
      [`Вам перевели 120 RUB от ${PERSON}`, 'RUB'],
      [`Вам перевели ₸5 000 от ${PERSON}`, 'KZT'],
    ])('still reads the figure with a currency as a credit: %s', (text, currency) => {
      expect(read(text)).toMatchObject({ currency, direction: 'credit' });
    });
  });
});
