import {
  CreatePayableBody,
  FilterPayablesBody,
  MarkPayablePaidBody,
  PayablesQuery,
  UpdatePayableBody,
} from '@/contracts';
import { decodeBody, decodeQuery, rejectedFields } from '../../../helpers/schema-body';

describe('Payables request validation', () => {
  it('rejects invalid due dates and non-uuid linked ids for create/update/export/mark-paid', () => {
    expect(
      rejectedFields(CreatePayableBody, {
        vendor: 'Acme',
        amount: 10,
        dueDate: 'not-a-date',
        linkedTransactionId: 'bad-id',
        statementId: 'also-bad',
      }),
    ).toEqual(expect.arrayContaining(['dueDate', 'linkedTransactionId', 'statementId']));
    expect(
      rejectedFields(UpdatePayableBody, {
        dueDate: 'still-not-a-date',
        linkedTransactionId: 'bad-id',
        statementId: 'also-bad',
      }),
    ).toEqual(expect.arrayContaining(['dueDate', 'linkedTransactionId', 'statementId']));
    expect(
      rejectedFields(FilterPayablesBody, { dueDateFrom: 'bad-date', dueDateTo: 'bad-date' }),
    ).toEqual(['dueDateFrom', 'dueDateTo']);
    expect(rejectedFields(MarkPayablePaidBody, { linkedTransactionId: 'bad-id' })).toEqual([
      'linkedTransactionId',
    ]);
  });

  it('refuses a bill with no vendor name, and keeps the name without the spaces around it', () => {
    const vendor = 'ACME Utilities';
    for (const blank of ['', '   ']) {
      expect(rejectedFields(CreatePayableBody, { vendor: blank, amount: 10 })).toEqual(['vendor']);
      expect(rejectedFields(UpdatePayableBody, { vendor: blank })).toEqual(['vendor']);
    }
    expect(decodeBody(CreatePayableBody, { vendor: `  ${vendor} `, amount: 10 }).value?.vendor).toBe(
      vendor,
    );
    expect(decodeBody(UpdatePayableBody, { vendor: ` ${vendor}` }).value?.vendor).toBe(vendor);
    expect(rejectedFields(CreatePayableBody, { vendor: 'x'.repeat(256), amount: 10 })).toEqual([
      'vendor',
    ]);
    expect(rejectedFields(CreatePayableBody, { vendor: ` ${'x'.repeat(255)} `, amount: 10 })).toEqual(
      [],
    );
  });

  it('rejects invalid dates in the list query too', () => {
    expect(
      decodeQuery(PayablesQuery, { dueDateFrom: 'bad-date', dueDateTo: 'bad-date' }).errors,
    ).not.toHaveLength(0);
  });

  it('allows clearing nullable update fields while keeping other inherited validation rules', () => {
    expect(
      rejectedFields(UpdatePayableBody, {
        vendor: 'Acme',
        amount: 10,
        linkedTransactionId: null,
        comment: null,
        statementId: null,
      }),
    ).toEqual([]);
  });
});
