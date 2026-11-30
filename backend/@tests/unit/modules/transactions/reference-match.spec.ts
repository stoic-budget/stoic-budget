import { compareReferences } from '../../../../src/modules/transactions/helpers/reference-match';

describe('compareReferences', () => {
  const reference = 'TX-0001';
  const syncAccount = '0b8f4c1e-5a7d-4e2b-9c3f-1a2b3c4d5e6f';

  it('one reference on both rows is one payment, whatever spaces or case', () => {
    expect(compareReferences({ reference }, { reference: ` ${reference.toLowerCase()} ` })).toBe(
      'same',
    );
  });

  it('two references from the same kind of file are two payments', () => {
    expect(
      compareReferences(
        { reference, fileType: 'ofx' },
        { reference: 'TX-0002', fileType: 'ofx' },
      ),
    ).toBe('different');
  });

  it('two provider ids of one synced account are two payments', () => {
    expect(
      compareReferences(
        { reference: `${syncAccount}:${reference}` },
        { reference: `${syncAccount}:TX-0002` },
      ),
    ).toBe('different');
  });

  it('says nothing when the references come from different sources', () => {
    expect(
      compareReferences({ reference, fileType: 'pdf' }, { reference: 'TX-0002', fileType: 'csv' }),
    ).toBe('unknown');
    // A synced row and an uploaded file of the same account number one payment differently.
    expect(
      compareReferences(
        { reference: `${syncAccount}:${reference}`, fileType: 'ofx' },
        { reference: 'TX-0002', fileType: 'ofx' },
      ),
    ).toBe('unknown');
    // Without a file kind nothing says the two numbering schemes are the same.
    expect(compareReferences({ reference }, { reference: 'TX-0002' })).toBe('unknown');
  });

  it('says nothing when a side has no reference', () => {
    expect(compareReferences({ reference }, { reference: null, fileType: 'ofx' })).toBe('unknown');
    expect(compareReferences({ reference: '  ' }, { reference })).toBe('unknown');
  });
});
