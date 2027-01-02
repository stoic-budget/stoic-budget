import { describe, expect, it } from 'vitest';
import { bookingOf } from '@/modules/statements/sms-booking';

const context = {
  channel: 'paste' as const,
  received: new Date('2026-11-28T10:00:00Z'),
  accounts: [],
  chosen: null,
  workspaceCurrency: 'EUR',
};

describe('an SMS amount past its currency\'s limit (#1725)', () => {
  it('is skipped as too large, never booked', () => {
    expect(
      bookingOf('USD 9500000000000.00 debited from A/c XX0011 at Example Kiosk', context),
    ).toEqual({ reason: 'too_large' });
  });

  it('books one at the limit', () => {
    const text = 'USD 9000000000000.00 debited from A/c XX0011 at Example Kiosk';
    const booking = bookingOf(text, context);
    expect('reason' in booking ? booking.reason : booking.sms.amount).toBe(9_000_000_000_000);
  });
});
