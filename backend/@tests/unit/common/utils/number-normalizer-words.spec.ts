import { normalizeNumber } from '../../../../src/common/utils/number-normalizer.util';

describe('a figure beside a word with a dot, or with an exponent', () => {
  it.each([
    ['Rs.500', 500],
    ['Rs. 1,234.00', 1234],
    ['-Rs.45.90', -45.9],
    ['1.5E-7', 1.5e-7],
    ['1.5e3', 1500],
    ['-2E2', -200],
    // Controls.
    ['.5', 0.5],
    ['1.234,56', 1234.56],
    ['1 500 руб.', 1500],
  ])('reads "%s" as %s', (text, value) => {
    expect(normalizeNumber(text)).toBe(value);
  });
});
