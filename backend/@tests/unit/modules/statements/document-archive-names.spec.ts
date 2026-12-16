import {
  type ArchivedDocument,
  dayOf,
  documentArchiveNames,
} from '../../../../src/modules/statements/helpers/document-archive-names';

const receipt = (fields: Partial<ArchivedDocument> = {}): ArchivedDocument => ({
  day: '2026-12-14',
  vendor: 'ACME Cloud',
  extension: '.pdf',
  ...fields,
});
const nameOne = (fields: Partial<ArchivedDocument>) => documentArchiveNames()(receipt(fields));

describe('documentArchiveNames', () => {
  it('files a document by month and vendor, named by its day and vendor', () => {
    expect(nameOne({})).toBe('2026-12/ACME Cloud/2026-12-14 ACME Cloud.pdf');
  });

  it('keeps the first day of a month in that month', () => {
    expect(nameOne({ day: '2026-12-01' })).toBe('2026-12/ACME Cloud/2026-12-01 ACME Cloud.pdf');
  });

  it('keeps the original extension as it was written', () => {
    expect(nameOne({ extension: '.JPG' })).toMatch(/ACME Cloud\.JPG$/);
    expect(nameOne({ extension: '' })).toMatch(/ACME Cloud$/);
  });

  it('puts a document without a date in no-date', () => {
    expect(nameOne({ day: null })).toBe('no-date/ACME Cloud/ACME Cloud.pdf');
  });

  it('numbers files that would take the same name, whatever their case', () => {
    const nameOf = documentArchiveNames();
    expect([
      nameOf(receipt()),
      nameOf(receipt()),
      nameOf(receipt({ vendor: 'acme cloud' })),
      nameOf(receipt({ extension: '.png' })),
    ]).toEqual([
      '2026-12/ACME Cloud/2026-12-14 ACME Cloud.pdf',
      '2026-12/ACME Cloud/2026-12-14 ACME Cloud (2).pdf',
      '2026-12/acme cloud/2026-12-14 acme cloud (3).pdf',
      '2026-12/ACME Cloud/2026-12-14 ACME Cloud.png',
    ]);
  });

  it.each([
    ['a/b', 'a-b'],
    ['..', 'document'],
    ['../../etc', '-..-etc'],
    ['Re: your "plan"?', 'Re- your -plan-'],
    ['   ', 'document'],
    ['Store Inc.', 'Store Inc'],
  ])('makes the vendor %j one safe folder name', (vendor, folder) => {
    expect(nameOne({ vendor }).split('/')).toEqual(['2026-12', folder, `2026-12-14 ${folder}.pdf`]);
  });
});

describe('dayOf', () => {
  it.each([
    ['2026-12-14', '2026-12-14'],
    ['2026-12-14T23:30:00.000Z', '2026-12-14'],
    ['14.12.2026', null],
    ['2026-13-01', null],
    ['', null],
    [undefined, null],
  ])('reads %j as %j', (value, day) => {
    expect(dayOf(value)).toBe(day);
  });
});
