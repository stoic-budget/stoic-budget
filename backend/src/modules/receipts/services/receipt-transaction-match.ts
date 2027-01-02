import { calculateStringSimilarity } from '../../../common/utils/string-similarity.util';
import { PREPAID_LOOKBACK_DAYS } from '../../e-invoices/einvoice-summary';

/** What the matcher needs from a receipt. */
export interface ReceiptMatchInput {
  amount: number;
  currency?: string | null;
  /** `YYYY-MM-DD`; without a date nothing is matched. */
  date?: string | null;
  vendor?: string | null;
  transactionType?: 'income' | 'expense' | 'transfer' | 'unknown';
}

/** What the matcher needs from a bank row. */
export interface MatchCandidate {
  id: string;
  transactionDate: Date | string;
  amount: number;
  currency: string;
  counterpartyName: string;
  vendorNormalized?: string | null;
  transactionType: string;
}

export interface ReceiptTransactionMatch {
  /** One id for a plain match, several when one order was charged per shipment. */
  transactionIds: string[];
  kind: 'single' | 'multi';
  /** 0..1 */
  score: number;
}

export interface ScoredCandidate {
  candidate: MatchCandidate;
  score: number;
  daysApart: number;
  vendorSimilarity: number;
}

export const RECEIPT_MATCH_DATE_WINDOW_DAYS = 3;
export const RECEIPT_MULTI_DATE_WINDOW_DAYS = 5;
export const RECEIPT_MATCH_AMOUNT_TOLERANCE = 0.01;
export const RECEIPT_MATCH_MIN_SCORE = 0.6;
/** Two candidates this close in score cannot be told apart; neither is suggested. */
export const RECEIPT_MATCH_MIN_GAP = 0.1;
const MAX_CHARGES_PER_ORDER = 4;
/** Names at least this alike are taken for the same payee. */
export const RECEIPT_SAME_PAYEE_SIMILARITY = 0.6;
const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(a: Date | string, b: Date | string): number {
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) / DAY_MS;
}

function normalize(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sameCurrency(receipt: ReceiptMatchInput, candidate: MatchCandidate): boolean {
  const wanted = normalize(receipt.currency).toUpperCase();
  return !wanted || wanted === normalize(candidate.currency).toUpperCase();
}

export function sameDirection(receipt: ReceiptMatchInput, candidate: MatchCandidate): boolean {
  if (receipt.transactionType === 'income') return candidate.transactionType === 'income';
  if (receipt.transactionType === 'expense') return candidate.transactionType === 'expense';
  return true;
}

function amountsClose(a: number, b: number, tolerance = RECEIPT_MATCH_AMOUNT_TOLERANCE): boolean {
  const scale = Math.max(Math.abs(a), Math.abs(b), 0.01);
  return Math.abs(Math.abs(a) - Math.abs(b)) / scale <= tolerance;
}

export function vendorSimilarity(
  receiptVendor: string | null | undefined,
  candidate: Pick<MatchCandidate, 'counterpartyName' | 'vendorNormalized'>,
): number {
  const vendor = normalize(receiptVendor);
  if (!vendor) return 0;
  const names = [candidate.counterpartyName, candidate.vendorNormalized]
    .map(normalize)
    .filter(Boolean);
  let best = 0;
  for (const name of names) {
    if (name.includes(vendor) || vendor.includes(name)) return 1;
    best = Math.max(best, calculateStringSimilarity(vendor, name));
  }
  return best;
}

/**
 * Scores every bank row that could be this receipt: same money, same
 * direction, within the date window. The score weighs the amount (it has to
 * match), how close the dates are and how much the names agree.
 */
export function scoreCandidates(
  receipt: ReceiptMatchInput,
  candidates: MatchCandidate[],
  windowDays = RECEIPT_MATCH_DATE_WINDOW_DAYS,
): ScoredCandidate[] {
  if (!(receipt.date && Number.isFinite(receipt.amount)) || receipt.amount <= 0) return [];
  const scored: ScoredCandidate[] = [];
  for (const candidate of candidates) {
    if (!(sameCurrency(receipt, candidate) && sameDirection(receipt, candidate))) continue;
    if (!amountsClose(receipt.amount, candidate.amount)) continue;
    const daysApart = daysBetween(receipt.date, candidate.transactionDate);
    if (daysApart > windowDays) continue;
    const similarity = vendorSimilarity(receipt.vendor, candidate);
    const score = 0.5 + 0.3 * (1 - daysApart / windowDays) + 0.2 * similarity;
    scored.push({ candidate, score, daysApart, vendorSimilarity: similarity });
  }
  return scored.sort((a, b) => b.score - a.score || a.daysApart - b.daysApart);
}

/**
 * One order, several charges: Amazon bills per shipment. Looks for a small set
 * of rows from the same payee, close in time, that add up to the receipt.
 * Smallest set first; the first that fits wins.
 */
export function findMultiChargeMatch(
  receipt: ReceiptMatchInput,
  candidates: MatchCandidate[],
): ReceiptTransactionMatch | null {
  if (!(receipt.date && Number.isFinite(receipt.amount)) || receipt.amount <= 0) return null;
  const pool = candidates.filter(
    candidate =>
      sameCurrency(receipt, candidate) &&
      sameDirection(receipt, candidate) &&
      Math.abs(candidate.amount) < receipt.amount &&
      daysBetween(receipt.date as string, candidate.transactionDate) <=
        RECEIPT_MULTI_DATE_WINDOW_DAYS &&
      vendorSimilarity(receipt.vendor, candidate) >= RECEIPT_SAME_PAYEE_SIMILARITY,
  );
  if (pool.length < 2) return null;

  // Group by payee so two unrelated merchants never get summed together.
  const groups = new Map<string, MatchCandidate[]>();
  for (const candidate of pool) {
    const key = normalize(candidate.vendorNormalized || candidate.counterpartyName);
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }

  for (let size = 2; size <= MAX_CHARGES_PER_ORDER; size += 1) {
    for (const rows of groups.values()) {
      if (rows.length < size) continue;
      const hit = findSubset(rows, size, receipt.amount);
      if (hit) {
        return { transactionIds: hit.map(row => row.id), kind: 'multi', score: 0.7 };
      }
    }
  }
  return null;
}

function findSubset(rows: MatchCandidate[], size: number, target: number): MatchCandidate[] | null {
  const chosen: MatchCandidate[] = [];
  const walk = (start: number, sum: number): MatchCandidate[] | null => {
    if (chosen.length === size) {
      return amountsClose(sum, target) ? [...chosen] : null;
    }
    for (let i = start; i < rows.length; i += 1) {
      const next = sum + Math.abs(rows[i].amount);
      if (next > target * (1 + RECEIPT_MATCH_AMOUNT_TOLERANCE)) continue;
      chosen.push(rows[i]);
      const found = walk(i + 1, next);
      chosen.pop();
      if (found) return found;
    }
    return null;
  };
  return walk(0, 0);
}

/**
 * The suggestion: the best single row when it is good enough and clearly
 * ahead of the runner-up, else a multi-charge set, else nothing. A wrong
 * attachment hides a real expense behind a receipt, so ties suggest nothing.
 */
export function matchReceiptToTransactions(
  receipt: ReceiptMatchInput,
  candidates: MatchCandidate[],
  windowDays = RECEIPT_MATCH_DATE_WINDOW_DAYS,
): ReceiptTransactionMatch | null {
  const scored = scoreCandidates(receipt, candidates, windowDays);
  const [best, second] = scored;
  if (best && best.score >= RECEIPT_MATCH_MIN_SCORE) {
    if (!second || best.score - second.score >= RECEIPT_MATCH_MIN_GAP) {
      return {
        transactionIds: [best.candidate.id],
        kind: 'single',
        score: Number(best.score.toFixed(2)),
      };
    }
    return null;
  }
  return findMultiChargeMatch(receipt, candidates);
}

/**
 * The suggestion for a receipt that may be a partly prepaid e-invoice: kept at
 * its total, the bank row still to come is the amount due (#1130). The total
 * is tried first; a fully prepaid invoice (due 0) was paid at the total.
 */
export function matchReceiptOrAmountDue(
  receipt: ReceiptMatchInput,
  candidates: MatchCandidate[],
  amountDue: number | null | undefined,
): ReceiptTransactionMatch | null {
  const match = matchReceiptToTransactions(receipt, candidates);
  if (match || !isPartAmountDue(amountDue, receipt.amount)) return match;
  return matchReceiptToTransactions({ ...receipt, amount: amountDue }, candidates);
}

/** Candidates scored by the total and, for a partly prepaid invoice, by the amount due: each at its best. */
export function scoreCandidatesOrAmountDue(
  receipt: ReceiptMatchInput,
  candidates: MatchCandidate[],
  amountDue: number | null | undefined,
  windowDays = RECEIPT_MATCH_DATE_WINDOW_DAYS,
): ScoredCandidate[] {
  const scored = scoreCandidates(receipt, candidates, windowDays);
  if (!isPartAmountDue(amountDue, receipt.amount)) return scored;
  const byId = new Map(scored.map(entry => [entry.candidate.id, entry]));
  for (const entry of scoreCandidates({ ...receipt, amount: amountDue }, candidates, windowDays)) {
    const known = byId.get(entry.candidate.id);
    if (!known || entry.score > known.score) byId.set(entry.candidate.id, entry);
  }
  return [...byId.values()].sort((a, b) => b.score - a.score || a.daysApart - b.daysApart);
}

function isPartAmountDue(amountDue: number | null | undefined, total: number): amountDue is number {
  return typeof amountDue === 'number' && amountDue > 0 && amountDue < total;
}

/**
 * A fully prepaid e-invoice was paid at the order, up to PREPAID_LOOKBACK_DAYS
 * before it was issued (and the bank may post a few days after): the row is
 * looked for in that span, the closest date first (#1130). Further back than
 * the usual window only a row of the same payee counts: a monthly charge of
 * the same price elsewhere is another payment.
 */
export function matchPrepaidReceipt(
  receipt: ReceiptMatchInput,
  candidates: MatchCandidate[],
): ReceiptTransactionMatch | null {
  if (!receipt.date) return null;
  const at = new Date(receipt.date).getTime();
  const inSpan = candidates.filter(row => {
    const ahead = new Date(row.transactionDate).getTime() - at;
    if (ahead > RECEIPT_MATCH_DATE_WINDOW_DAYS * DAY_MS) return false;
    return (
      ahead >= -RECEIPT_MATCH_DATE_WINDOW_DAYS * DAY_MS || looksLikeSeller(receipt.vendor, row)
    );
  });
  // A charge from the seller itself goes before another payee's of the price.
  const fromSeller = inSpan.filter(row => looksLikeSeller(receipt.vendor, row));
  return matchReceiptToTransactions(
    receipt,
    fromSeller.length > 0 ? fromSeller : inSpan,
    PREPAID_LOOKBACK_DAYS,
  );
}

/** Legal forms a seller's name carries that a bank's text leaves out. */
const LEGAL_FORMS = new Set(
  'gmbh mbh ag kg kgaa ohg ug gbr ev se ltd limited inc corp llc llp plc co sa sas sarl srl spa bv b v nv oy ab as aps'.split(
    ' ',
  ),
);
/** Words many companies share: a name that has only them in common is another company. */
const GENERIC_WORDS = new Set(
  `software services service online digital media solutions solution store stores shop shops
  group europe european international intl global deutsche deutschland germany post bank pay
  payment payments web systems system technologies technology tech consulting company trading
  holding emea uk us eu marketplace mktplace net com www the and und et de der die das la le of`.split(
    /\s+/,
  ),
);
const SELLER_PREFIX_MIN = 4;
/** What `calculateStringSimilarity` gives one name inside another. */
const SUBSTRING_SIMILARITY = 0.8;

const distinctive = (name: string | null | undefined): string =>
  normalize(name)
    .split(' ')
    .filter(word => word && !LEGAL_FORMS.has(word) && !GENERIC_WORDS.has(word))
    .join(' ');

/**
 * Whether a bank row's text could be a charge from this seller. Only the
 * seller's first distinctive word counts (no legal form, no generic word like
 * "software" or "services"): a bank word that is it, starts with it and goes on
 * with the seller's next words (`ACMESOFTW` for ACME Software), or is a cut
 * of it of four letters or more. A near-identical name (a typo) counts too,
 * on the distinctive words only.
 */
export function looksLikeSeller(
  seller: string | null | undefined,
  row: Pick<MatchCandidate, 'counterpartyName' | 'vendorNormalized'>,
): boolean {
  const words = normalize(seller)
    .split(' ')
    .filter(word => word && !LEGAL_FORMS.has(word));
  const index = words.findIndex(word => !GENERIC_WORDS.has(word));
  if (index < 0) return false;
  const first = words[index];
  const rest = words.slice(index + 1).join('');
  const tokens = [row.counterpartyName, row.vendorNormalized]
    .flatMap(name => normalize(name).split(' '))
    .filter(Boolean);
  const named = tokens.some(
    token =>
      token === first ||
      (first.length >= SELLER_PREFIX_MIN &&
        token.startsWith(first) &&
        rest.startsWith(token.slice(first.length))) ||
      (token.length >= SELLER_PREFIX_MIN && first.startsWith(token)),
  );
  if (named) return true;
  // Near-identical names only: the similarity gives any substring 0.8
  // (`exampleville` holds `example`), and that is no evidence.
  const own = distinctive(seller);
  return [row.counterpartyName, row.vendorNormalized]
    .map(distinctive)
    .some(
      name => Boolean(own && name) && calculateStringSimilarity(own, name) > SUBSTRING_SIMILARITY,
    );
}
