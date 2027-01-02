import { withContinuation } from '@/modules/parsing/helpers/table-continuation.helper';

describe('withContinuation', () => {
  it('appends a wrapped line to the purpose', () => {
    expect(withContinuation('Оплата по договору', 'за ноябрь')).toBe('Оплата по договору за ноябрь');
  });

  it('keeps the КНП code at the end', () => {
    expect(withContinuation('Оплата по договору КНП 859', 'за ноябрь')).toBe(
      'Оплата по договору за ноябрь КНП 859',
    );
    expect(withContinuation('КНП 859', 'за ноябрь')).toBe('за ноябрь КНП 859');
  });

  it('starts an empty purpose with the wrapped line', () => {
    expect(withContinuation('', 'за ноябрь')).toBe('за ноябрь');
  });
});
