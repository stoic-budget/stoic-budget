import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  dateReadingNotes,
  findDocumentDate,
  isStaleDateReadingNote,
} from '@/common/utils/document-date.util';

const isoOf = (text: string, options = {}) =>
  findDocumentDate(text, options)?.date.toISOString().slice(0, 10);

describe('findDocumentDate', () => {
  describe('real invoices', () => {
    // pdf-parse output with the label glued to its value ("Date of issueJune 21, 2026").
    const invoice = (name: string) =>
      readFileSync(join(__dirname, '../../modules/parsing/fixtures/invoices', name), 'utf8');

    it.each([
      ['captions-invoice.txt', '2026-06-21'],
      ['anthropic-receipt.txt', '2026-09-21'],
    ])('reads the date of %s', (file, iso) => {
      expect(isoOf(invoice(file))).toBe(iso);
    });

    it('reads the date pdf-parse produces once the NUL separators are gone', () => {
      const text = invoice('captions-invoice.txt').replace(/\0/g, '');

      expect(isoOf(text)).toBe('2026-06-21');
    });
  });

  describe('labels', () => {
    it('prefers the date paid over the date of issue', () => {
      const text = ['Date of issue June 1, 2026', 'Date paid June 5, 2026'].join('\n');

      expect(isoOf(text)).toBe('2026-06-05');
    });

    it('prefers a labelled date over an unlabelled one that comes first', () => {
      const text = ['Ref ABC 12.05.2026', 'Invoice date: 14.05.2026'].join('\n');

      expect(isoOf(text)).toBe('2026-05-14');
    });

    it.each([
      ['Due date: 30.06.2026\nTotal 10.00'],
      ['$24.99 USD due June 21, 2026'],
      ['Отчет сформирован пользователем 26.11.2025 9:18'],
      ['Billing period 01.06.2026'],
      ['Fällig am 30.06.2026'],
      ['Return by 18.12.2026'],
      ['Returns accepted until Dec 18, 2026'],
      ['Rückgabe bis 18.12.2026'],
    ])('never takes a due date, a period, a return-by or a print date: %s', text => {
      expect(findDocumentDate(text)).toBeUndefined();
    });

    it('skips the due date on a line that also has the issue date', () => {
      expect(isoOf('Date: 01.06.2026 Due: 15.06.2026')).toBe('2026-06-01');
    });

    it('takes the label from the line above when the date stands alone', () => {
      const text = ['Due date', '30.06.2026', 'Datum', '02.06.2026'].join('\n');

      expect(isoOf(text)).toBe('2026-06-02');
    });

    it('does not take the end of a service period', () => {
      expect(findDocumentDate('Jun 21 Jul 21, 2026')).toBeUndefined();
      expect(findDocumentDate('Jun 21 – Jul 21, 2026')).toBeUndefined();
    });
  });

  describe('formats', () => {
    it.each([
      ['Date: June 21, 2026', '2026-06-21'],
      ['Date: Jun 21st 2026', '2026-06-21'],
      ['Дата: 21 июня 2026 г.', '2026-06-21'],
      ['Rechnungsdatum: 21. Juni 2026', '2026-06-21'],
      ['Fecha: 21 de junio de 2026', '2026-06-21'],
      ['Data: 21 czerwca 2026', '2026-06-21'],
      ['Дата: 21 червня 2026', '2026-06-21'],
      ['Date: 21 juin 2026', '2026-06-21'],
      ['Date: 2026-06-21', '2026-06-21'],
      ['Date: 21.06.2026', '2026-06-21'],
      ['Date: 21/06/2026', '2026-06-21'],
      ['Datum 21.06.26 14:33', '2026-06-21'],
      ['Date: 6/21/2026', '2026-06-21'],
      // Day, month name and year joined by one mark (#1823).
      ['Invoice Date: 21-Jun-2026', '2026-06-21'],
      ['Date: 21-JUN-2026 10:15', '2026-06-21'],
      ['Date 21/Jun/2026', '2026-06-21'],
      ['Date: 21-Jun-26', '2026-06-21'],
      ['Date: 3-Mar-2026', '2026-03-03'],
      ['Fecha: 21-jun-2026', '2026-06-21'],
    ])('reads "%s"', (text, iso) => {
      expect(isoOf(text)).toBe(iso);
    });

    it('is a calendar date, whatever the server time zone', () => {
      expect(findDocumentDate('Date: 21.06.2026')?.date.toISOString()).toBe(
        '2026-06-21T00:00:00.000Z',
      );
    });

    it('does not read a month inside another word', () => {
      expect(findDocumentDate('Kumar 21, 2026')).toBeUndefined();
    });

    it.each([
      ['Date: 31.02.2026'],
      ['Date: 11.11.9301'],
      ['Ref 111.11.93011'],
      ['Phone 053-5000369'],
      ['Date: 31-Feb-2026'],
      ['Ref 21-Jun/2026'],
      ['Order 21-Jun-20261'],
      ['Order PO-12-MAR-24'],
      ['Qty 2/May/25.00'],
    ])('ignores what is not a real date: %s', text => {
      expect(findDocumentDate(text)).toBeUndefined();
    });
  });

  describe('day or month first', () => {
    it('settles the order when one number cannot be a month', () => {
      expect(findDocumentDate('Date: 13/06/2026', { monthFirst: true })).toEqual({
        date: new Date('2026-06-13'),
        ambiguous: false,
      });
    });

    it('reads an ambiguous date day first unless told otherwise, and says so', () => {
      expect(findDocumentDate('תאריך 08/07/2026')).toEqual({
        date: new Date('2026-07-08'),
        ambiguous: true,
        other: new Date('2026-08-07'),
      });
      expect(isoOf('Date: 08/07/2026', { monthFirst: true })).toBe('2026-08-07');
    });

    it.each([
      ['Date: 05.10.2026', '2026-10-05'],
      ['Date: 09.11.2026', '2026-11-09'],
      ['Date: 12.11.26', '2026-11-12'],
    ])('reads a dotted date day first, with nothing to say on a document from anywhere: %s', (text, iso) => {
      expect(findDocumentDate(text)).toEqual({ date: new Date(iso), ambiguous: false });
    });

    it.each([
      ['Date: 05.10.2026', '2026-10-05', '2026-05-10'],
      ['Date: 09.11.2026', '2026-11-09', '2026-09-11'],
    ])('reads a dotted date day first on a US document too, but says it could be month first: %s', (text, iso, other) => {
      expect(findDocumentDate(text, { monthFirst: true })).toEqual({
        date: new Date(iso),
        ambiguous: true,
        other: new Date(other),
      });
    });

    it('turns a dotted date month first only by another dotted date on a US document, and says so', () => {
      expect(findDocumentDate('Date: 07.08.2026\nReturn by 12.25.2026', { monthFirst: true })).toEqual({
        date: new Date('2026-07-08'),
        ambiguous: true,
        other: new Date('2026-08-07'),
      });
      expect(findDocumentDate('Date: 07.08.2026\nReturn by 25.12.2026', { monthFirst: true })).toEqual({
        date: new Date('2026-08-07'),
        ambiguous: false,
      });
    });

    it.each([
      ['ACME Store\nDate: 05.10.2026\nTOTAL 30.00 EUR\nPOS software 1.13.2026', '2026-10-05', '2026-05-10'],
      ['ACME Store\nDatum: 05.10.2026\nSumme 30,00 EUR\nKasse 3 Build 2.14.2025', '2026-10-05', '2026-05-10'],
    ])('never lets a dotted "1.13.2026" turn a dotted date month first unsaid: %s', (text, iso, other) => {
      expect(findDocumentDate(text)).toEqual({
        date: new Date(iso),
        ambiguous: true,
        other: new Date(other),
      });
    });

    it('keeps the other reading of a guessed date', () => {
      expect(findDocumentDate('Date: 07/08/2026', { monthFirst: true })).toEqual({
        date: new Date('2026-07-08'),
        ambiguous: true,
        other: new Date('2026-08-07'),
      });
    });

    it('lets another date on the page settle the order', () => {
      const text = 'Date: 07/08/2026\nReturn by 08/31/2026';
      expect(findDocumentDate(text)).toEqual({ date: new Date('2026-07-08'), ambiguous: false });
      expect(isoOf('Date: 07/08/2026\nReturn by 31/08/2026', { monthFirst: true })).toBe(
        '2026-08-07',
      );
    });

    it('takes no order from a "date" that is no real day', () => {
      expect(findDocumentDate('Date: 05/10/2026\nStore 12/34/5678\nTOTAL 6.00 EUR')).toEqual({
        date: new Date('2026-10-05'),
        ambiguous: true,
        other: new Date('2026-05-10'),
      });
      expect(findDocumentDate('Date: 05/10/2026\nRef 01/13/1901\nTOTAL 6.00 EUR')).toEqual({
        date: new Date('2026-10-05'),
        ambiguous: true,
        other: new Date('2026-05-10'),
      });
    });

    it('never lets a version number turn a dotted US date unsaid', () => {
      expect(
        findDocumentDate('App v1.13.2026\nDate: 09.11.2026\nTOTAL 6.00 USD', { monthFirst: true }),
      ).toEqual({
        date: new Date('2026-09-11'),
        ambiguous: true,
        other: new Date('2026-11-09'),
      });
    });

    it('takes no order from a dotted time', () => {
      expect(findDocumentDate('Dato: 05.10.2026\nkl. 09.30.15')).toEqual({
        date: new Date('2026-10-05'),
        ambiguous: false,
      });
    });

    it('takes no order from a number that is no date', () => {
      expect(findDocumentDate('Date: 07-08-2026\nTel 12-34-56', { monthFirst: true })).toEqual({
        date: new Date('2026-07-08'),
        ambiguous: true,
        other: new Date('2026-08-07'),
      });
    });

    it('takes no order from a date with another separator', () => {
      expect(findDocumentDate('Date: 07/08/2026\nPrinted 13.05.2026', { monthFirst: true })).toEqual({
        date: new Date('2026-07-08'),
        ambiguous: true,
        other: new Date('2026-08-07'),
      });
    });
  });

  describe('dateReadingNotes', () => {
    it('names both readings of a guessed date', () => {
      const found = findDocumentDate('Date: 07/08/2026', { monthFirst: true });
      expect(dateReadingNotes(found)).toEqual(['date_order_guessed:2026-07-08:2026-08-07']);
    });

    it('says nothing about a settled date or none', () => {
      expect(dateReadingNotes(findDocumentDate('Date: 05.10.2026'))).toEqual([]);
      expect(dateReadingNotes(undefined)).toEqual([]);
    });
  });

  describe('isStaleDateReadingNote', () => {
    const note = 'date_order_guessed:2026-07-08:2026-08-07';

    it('keeps a note while the receipt has the date read and nobody confirmed it', () => {
      expect(isStaleDateReadingNote(note, '2026-07-08')).toBe(false);
      expect(isStaleDateReadingNote(note, '2026-07-08', null)).toBe(false);
    });

    it('drops it once the date changed or was confirmed', () => {
      expect(isStaleDateReadingNote(note, '2026-08-07')).toBe(true);
      expect(isStaleDateReadingNote(note, '2026-07-08', '2026-07-08')).toBe(true);
    });

    it('comes back for another guessed date than the one confirmed', () => {
      expect(isStaleDateReadingNote(note, '2026-07-08', '2026-03-04')).toBe(false);
    });

    it('leaves other issues alone', () => {
      expect(isStaleDateReadingNote('missing_amount', '2026-08-07', '2026-08-07')).toBe(false);
    });
  });
});
