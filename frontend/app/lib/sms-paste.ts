/** The window event that opens the paste dialog, with the text to put in it, if any. */
export const OPEN_SMS_PASTE_EVENT = 'sms-paste:open';

export type OpenSmsPasteDetail = { text?: string };

export function openSmsPaste(text?: string): void {
  const detail: OpenSmsPasteDetail = { text };
  window.dispatchEvent(new CustomEvent(OPEN_SMS_PASTE_EVENT, { detail }));
}

/** The sender's own day, YYYY-MM-DD: a message that prints no date is booked on it. */
export function localDay(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A figure beside a currency, or one with cents. */
const MONEY =
  /(?:[$€£₹₪₦₸₽]|\b(?:rs\.?|inr|ils|nis|usd|eur|kes|ksh|ngn|zar|kzt|rub)\b|тг|ש"ח)\s?\d|\d[.,]\d{2}\b/iu;
/** A word a bank uses when money moved. */
const MOVED =
  /(?:debited|credited|spent|purchase|paid|sent|received|withdrawn|charged|txn|списан|зачислен|покупка|оплата|перевод|חויב|זוכה|עסקה)/iu;

/**
 * Whether pasted text reads like a bank's message, so the page can offer to
 * add it. Only a hint, the server reads it: a false "yes" costs one dismissed
 * offer.
 */
export function looksLikeBankSms(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.length >= 15 && trimmed.length <= 4000 && MONEY.test(trimmed) && MOVED.test(trimmed)
  );
}
