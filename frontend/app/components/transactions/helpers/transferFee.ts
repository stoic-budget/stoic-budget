import { roundToCurrency } from '@/app/lib/contracts/money/minor';
import type { Transaction } from '../types';

/** A fee over this share of the sent amount is not a fee; the same limit the server keeps. */
const FEE_MAX_SHARE = 0.05;

/** What the transfer lost on the way, when `row` and `candidate` are its two legs in one currency. */
export function feeBetween(row: Transaction, candidate: Transaction): number | null {
  if ((row.currency || '').toUpperCase() !== (candidate.currency || '').toUpperCase()) return null;
  if (row.transactionType === candidate.transactionType) return null;
  const [sent, received] = row.transactionType === 'expense' ? [row, candidate] : [candidate, row];
  const fee = roundToCurrency(Math.abs(sent.amount) - Math.abs(received.amount), row.currency);
  return fee > 0 && fee <= Math.abs(sent.amount) * FEE_MAX_SHARE ? fee : null;
}
