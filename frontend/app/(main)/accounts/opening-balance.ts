import { readTypedMoney } from '@/app/lib/typed-money';

/** What a `decimal(15,2)` column holds, as for the credit limit. */
const MAX_OPENING_BALANCE = 10_000_000_000_000;

/**
 * The opening balance as typed: "1 500", "1.500", "1’500", "1,500.50",
 * "1.500,50", "−200" and ",5" all read as people mean them; empty is 0;
 * anything that could mean two things, or that the column cannot hold, is
 * 'invalid', so the form says so instead of saving a number the person did
 * not type ("1 500" used to be saved as 0, "1.500" as 1.5).
 */
export function parseOpeningBalance(text: string, currency?: string): number | 'invalid' {
  if (text.trim() === '') {
    return 0;
  }
  const value = readTypedMoney(text, currency, { grouped: true, signed: true, minorOnly: true });
  return value !== null && Math.abs(value) < MAX_OPENING_BALANCE ? value : 'invalid';
}
