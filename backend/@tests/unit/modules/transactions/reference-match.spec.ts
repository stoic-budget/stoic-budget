import { compareReferences } from '../../../../src/modules/transactions/helpers/reference-match';

describe('compareReferences', () => {
  const reference = 'TX-0001';
  const syncAccount = '0b8f4c1e-5a7d-4e2b-9c3f-1a2b3c4d5e6f';

  it('one bank id on both rows is one payment, whatever spaces or case', () => {
    expect(
      compareReferences(
        { reference, fileType: 'ofx' },
        { reference: ` ${reference.toLowerCase()} `, fileType: 'ofx' },
      ),
    ).toBe('same');
    expect(
      compareReferences(
        { reference: `${syncAccount}:${reference}` },
        { reference: `${syncAccount}:${reference}` },
      ),
    ).toBe('same');
  });

  it('two bank ids from the same kind of file are two payments', () => {
    expect(
      compareReferences({ reference, fileType: 'camt' }, { reference: 'TX-0002', fileType: 'camt' }),
    ).toBe('different');
    expect(
      compareReferences(
        { reference: `${syncAccount}:${reference}` },
        { reference: `${syncAccount}:TX-0002` },
      ),
    ).toBe('different');
  });

  it('believes no "document number" a PDF or CSV parser found, equal or not', () => {
    // A variable symbol the payer repeats on every rent payment.
    const rent = '2026001';
    expect(compareReferences({ reference: rent, fileType: 'pdf' }, { reference: rent, fileType: 'pdf' })).toBe(
      'unknown',
    );
    expect(compareReferences({ reference, fileType: 'csv' }, { reference: 'TX-0002', fileType: 'csv' })).toBe(
      'unknown',
    );
  });

  it('says nothing when the references come from different sources', () => {
    expect(
      compareReferences(
        { reference: `${syncAccount}:${reference}`, fileType: 'ofx' },
        { reference: 'TX-0002', fileType: 'ofx' },
      ),
    ).toBe('unknown');
    expect(compareReferences({ reference, fileType: 'ofx' }, { reference, fileType: 'camt' })).toBe('unknown');
    expect(compareReferences({ reference }, { reference })).toBe('unknown');
  });

  it('says nothing when a side has no reference, or only a placeholder for one', () => {
    expect(compareReferences({ reference, fileType: 'ofx' }, { reference: null, fileType: 'ofx' })).toBe(
      'unknown',
    );
    expect(
      compareReferences({ reference: 'NOTPROVIDED', fileType: 'camt' }, { reference: 'NOTPROVIDED', fileType: 'camt' }),
    ).toBe('unknown');
    expect(compareReferences({ reference: 'NONREF', fileType: 'mt940' }, { reference, fileType: 'mt940' })).toBe(
      'unknown',
    );
  });
});
