import { describe, expect, it } from 'vitest';
import content from './receipt-issues.content';
import { isReadingNote, type ReceiptIssueLabels, receiptIssueLabel } from './receipt-issue-label';

type Translations = Record<string, string>;
const inLanguage = (locale: string): ReceiptIssueLabels => {
  const pick = (entry: unknown) =>
    (entry as { translation: Translations }).translation[locale] as string;
  const c = content.content;
  return {
    missingAmount: pick(c.missingAmount),
    missingDate: pick(c.missingDate),
    potentialDuplicate: pick(c.potentialDuplicate),
    pagesNotRead: pick(c.pagesNotRead),
    pageUnreadable: pick(c.pageUnreadable),
    notRead: pick(c.notRead),
    moreThanOneReceipt: pick(c.moreThanOneReceipt),
  };
};

describe('receiptIssueLabel', () => {
  const en = inLanguage('en');

  it('says which pages of a long scan were read', () => {
    expect(receiptIssueLabel('scan_pages_not_read:5:8', en)).toBe('Only pages 1–5 of 8 were read');
  });

  it('says which page could not be read and that the rest are missing', () => {
    expect(receiptIssueLabel('scan_page_unreadable:3', en)).toBe(
      'Page 3 could not be read, so pages from 3 on are missing',
    );
  });

  it('says that nothing could be read, and what to do about it', () => {
    expect(receiptIssueLabel('scan_not_read', en)).toBe(
      'This receipt could not be read; fill it in by hand or upload the photo again',
    );
  });

  it('says a PDF held more than one receipt', () => {
    expect(receiptIssueLabel('scan_more_than_one_receipt', en)).toBe(
      'This PDF seems to hold more than one receipt; only the first was read',
    );
  });

  it('fills the numbers in every language', () => {
    expect(receiptIssueLabel('scan_pages_not_read:5:8', inLanguage('ru'))).toBe(
      'Прочитаны только страницы 1–5 из 8',
    );
    const locales = Object.keys(
      (content.content.pagesNotRead as unknown as { translation: Translations }).translation,
    );
    expect(locales).toHaveLength(35);
    for (const locale of locales) {
      const labels = inLanguage(locale);
      expect(receiptIssueLabel('scan_pages_not_read:5:8', labels)).toMatch(/5[\s\S]*8|8[\s\S]*5/);
      expect(receiptIssueLabel('scan_page_unreadable:3', labels)).not.toContain('{{');
    }
  });

  it('keeps the labels Review already had, and shows other issues as they are', () => {
    expect(receiptIssueLabel('missing_amount', en)).toBe('no amount');
    expect(receiptIssueLabel('Line items sum (52.00) does not match the total', en)).toBe(
      'Line items sum (52.00) does not match the total',
    );
  });

  it('tells reading notes from other issues', () => {
    expect(isReadingNote('scan_page_unreadable:2')).toBe(true);
    expect(isReadingNote('missing_amount')).toBe(false);
  });
});
