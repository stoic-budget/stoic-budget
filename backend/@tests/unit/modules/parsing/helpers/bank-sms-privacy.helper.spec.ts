import { withoutPrivateFigures } from '@/modules/parsing/helpers/bank-sms-privacy.helper';

// Invented messages in the shape banks send them.
describe('withoutPrivateFigures', () => {
  it.each([
    [
      'Rs.450.00 debited from A/c XX0001 on 29-11-26 at ACME Store. Avl Bal Rs 9,550.00',
      'Rs.450.00 debited from A/c XX0001 on 29-11-26 at ACME Store. Avl Bal Rs •••',
    ],
    [
      'INR 500.00 spent on Credit Card XX0001 at ACME Store. Avl Lmt: INR 2,00,000.00',
      'INR 500.00 spent on Credit Card XX0001 at ACME Store. Avl Lmt: INR •••',
    ],
    [
      'Покупка 1 250,00 ₸ ACME Store. Карта *0001. Доступно 98 750,00 ₸',
      'Покупка 1 250,00 ₸ ACME Store. Карта *0001. Доступно ••• ₸',
    ],
    [
      'Ksh1,250.00 sent to MEMBER ONE. New WALLET balance is Ksh3,400.00. Transaction cost, Ksh13.00.',
      'Ksh1,250.00 sent to MEMBER ONE. New WALLET balance is Ksh•••. Transaction cost, Ksh13.00.',
    ],
    [
      'Rs 500.00 debited from A/c XX0001 at ACME Store. Not you? Use code 482913 to block.',
      'Rs 500.00 debited from A/c XX0001 at ACME Store. Not you? Use code ••• to block.',
    ],
    [
      'Spent KWD 12.500 at ACME Store. Avl Bal 1234.567 KWD',
      'Spent KWD 12.500 at ACME Store. Avl Bal ••• KWD',
    ],
  ])('hides the balance, the limit and a code of %s', (message, kept) => {
    expect(withoutPrivateFigures(message)).toBe(kept);
  });

  it('keeps a message with nothing private as it is', () => {
    const message = 'Spent USD 12.00 at ACME Store with card 0001 on 29-11-26. Ref 4829.';
    expect(withoutPrivateFigures(message)).toBe(message);
  });
});
