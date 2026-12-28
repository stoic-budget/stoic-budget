import { receiptIssues } from '@/modules/review-inbox/receipt-issues';

const NOTE = 'date_order_guessed:2026-07-08:2026-08-07';

describe('receiptIssues', () => {
  it('keeps the note of a date read both ways while the receipt still has that date', () => {
    expect(
      receiptIssues({ parsedData: { amount: 6, date: '2026-07-08', validationIssues: [NOTE] }, metadata: {} }),
    ).toEqual([NOTE]);
  });

  it('drops it once someone changed the date', () => {
    expect(
      receiptIssues({ parsedData: { amount: 6, date: '2026-08-07', validationIssues: [NOTE] }, metadata: {} }),
    ).toEqual([]);
  });

  it('drops it once someone said the date is right', () => {
    expect(
      receiptIssues({
        parsedData: {
          amount: 6,
          date: '2026-07-08',
          dateOrderConfirmed: '2026-07-08',
          validationIssues: [NOTE],
        },
        metadata: {},
      }),
    ).toEqual([]);
  });

  it('still adds what is missing, and keeps other issues', () => {
    const mismatch = 'Line items sum (52.00) does not match the total; line items dropped';
    expect(receiptIssues({ parsedData: { validationIssues: [mismatch] }, metadata: {} })).toEqual(
      [mismatch, 'missing_amount', 'missing_date'],
    );
  });
});
