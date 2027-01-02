import { unreadFields } from '../../../../src/modules/statements/decimal-mark-answer';

describe('unreadFields', () => {
  it("drops the last reading's period, so a failed re-read does not keep it", () => {
    expect(unreadFields({ parsingDetails: null })).toMatchObject({
      statementDateFrom: null,
      statementDateTo: null,
    });
  });
});
