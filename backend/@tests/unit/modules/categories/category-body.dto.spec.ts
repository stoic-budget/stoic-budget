import { CreateCategoryBody, UpdateCategoryBody } from '@/contracts';
import { decodeBody, rejectedFields } from '../../../helpers/schema-body';

describe('Category request validation', () => {
  const name = 'Office supplies';

  it('refuses a category with no name, on create and on rename', () => {
    for (const blank of ['', '   ']) {
      expect(rejectedFields(CreateCategoryBody, { name: blank, type: 'expense' })).toEqual(['name']);
      expect(rejectedFields(UpdateCategoryBody, { name: blank })).toEqual(['name']);
    }
  });

  it('keeps the name without the spaces around it, so "Office supplies " is the same category', () => {
    expect(decodeBody(CreateCategoryBody, { name: ` ${name}  `, type: 'expense' }).value?.name).toBe(
      name,
    );
    expect(decodeBody(UpdateCategoryBody, { name: `${name} ` }).value?.name).toBe(name);
  });

  it('still lets a rename leave the name out', () => {
    expect(rejectedFields(UpdateCategoryBody, { color: '#000000' })).toEqual([]);
  });
});
