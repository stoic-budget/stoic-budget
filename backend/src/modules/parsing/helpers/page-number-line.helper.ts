/**
 * The word a page number is printed after, in the languages receipts come in:
 * "Page 2 of 3", "Seite 2 von 3", "Página 2 de 3", "Страница 2 из 3", "Str. 2 z 3".
 */
const PAGE_WORD =
  '(?:page|pg\\.?|seite|s\\.|p[áa]gina|p[áa]g\\.?|страница|стр\\.?|strona|str\\.?|str[áa]nka|strana|sida|side|sivu|sayfa|blatt)';
/** What joins the page to the count: "of", "von", "de", "из", "z", "/"… */
const OF_WORD = '(?:of|von|de|di|из|з|z|ze|od|av|af|sur|/)';
/** A page number as OCR reads it: "1" can come out as "l", "I" or "|" ("Page lofl"). */
const NUMBER = '[\\dIl|]{1,4}';

// Without "of N", the number needs a space or a real digit: "Pagel" is a name.
const PAGE_NUMBER_LINE = new RegExp(
  `^${PAGE_WORD}(?:\\s*${NUMBER}\\s*${OF_WORD}\\s*${NUMBER}|\\s+${NUMBER}|\\d{1,4})\\.?$`,
  'iu',
);

/**
 * A line that is only a page number, as a scan's footer prints it. Such a
 * line says nothing about the purchase, and its numbers would otherwise be
 * read as prices.
 */
export function isPageNumberLine(line: string): boolean {
  return PAGE_NUMBER_LINE.test(line.replace(/\s+/g, ' ').trim());
}

/**
 * A document's text as trimmed lines, without blank lines and without page
 * footers ("Page 1 of 2"), which are no part of the purchase.
 */
export function purchaseLines(text: string): string[] {
  return text
    .split('\n')
    .map(line => line.replace(/\u00a0/g, ' ').trim())
    .filter(line => line && !isPageNumberLine(line));
}
