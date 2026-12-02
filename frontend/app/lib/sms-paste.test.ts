import { afterEach, describe, expect, it, vi } from 'vitest';
import { localDay, looksLikeBankSms, OPEN_SMS_PASTE_EVENT, openSmsPaste } from './sms-paste';

// Invented messages in the shape banks send them.
describe('looksLikeBankSms', () => {
  it.each([
    'Rs.450.00 debited from A/c XX0001 on 29-11-26 at ACME Store',
    'Покупка 1 250,00 ₸ ACME Store. Карта *0001',
    'בוצעה עסקה בסך 45.90 ש"ח ב-ACME Store',
    'Ksh1,250.00 sent to MEMBER ONE on 30/11/26',
  ])('offers %s', text => {
    expect(looksLikeBankSms(text)).toBe(true);
  });

  it.each([
    'Lunch with Member One on Friday',
    'Invoice 2026-11 total 45.90',
    'Rs.450.00',
    'x'.repeat(5000),
  ])('does not offer %s', text => {
    expect(looksLikeBankSms(text)).toBe(false);
  });
});

describe('localDay', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });

  it("is the sender's own calendar day, not the UTC one", () => {
    // Half past midnight in Jerusalem is still the evening before in UTC.
    process.env.TZ = 'Asia/Jerusalem';
    expect(localDay(new Date('2026-11-29T22:30:00Z'))).toBe('2026-11-30');
  });
});

describe('openSmsPaste', () => {
  it('asks the host to open with the pasted text', () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_SMS_PASTE_EVENT, heard);
    openSmsPaste('Rs 1.00 debited');
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toEqual({ text: 'Rs 1.00 debited' });
    window.removeEventListener(OPEN_SMS_PASTE_EVENT, heard);
  });
});
