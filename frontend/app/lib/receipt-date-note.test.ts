import { describe, expect, it } from 'vitest';
import { dateOrderNoteOf, fillNote, parseDateOrderNote } from './receipt-date-note';

describe('receipt date note', () => {
  it('reads both readings out of the code', () => {
    expect(parseDateOrderNote('date_order_guessed:2026-07-08:2026-08-07')).toEqual({
      read: '2026-07-08',
      other: '2026-08-07',
    });
    expect(parseDateOrderNote('missing_amount')).toBeNull();
    expect(parseDateOrderNote('date_order_guessed:2026-07-08')).toBeNull();
  });

  it('finds the note among other issues', () => {
    expect(dateOrderNoteOf(['missing_amount', 'date_order_guessed:2026-07-08:2026-08-07'])).toEqual({
      read: '2026-07-08',
      other: '2026-08-07',
    });
    expect(dateOrderNoteOf(undefined)).toBeNull();
  });

  it('fills the places of a template', () => {
    expect(fillNote('Use {other}', { other: 'Aug 7, 2026' })).toBe('Use Aug 7, 2026');
  });
});
