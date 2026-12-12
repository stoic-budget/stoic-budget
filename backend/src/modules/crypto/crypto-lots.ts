/**
 * Cost basis, FIFO.
 *
 * What a coin cost is not a property of the coin, it is a property of the lots it
 * was bought in: 1 ETH bought at 1 000 and 1 ETH bought at 3 000 are two lots, and
 * selling one of them realises a gain against the older one first. Everything here
 * is a pure function of the events, so the rule can be read and tested on its own.
 *
 * Two honest limits are built in. A disposal with no purchase behind it — coins
 * that arrived before the wallet was connected, or beyond the history the explorer
 * returns — realises nothing rather than inventing a gain from a zero cost; the
 * asset is marked `incomplete` so the page can say the basis is partial. And the
 * quantity tracked here is the quantity the events describe, which the caller
 * compares against the balance the chain actually reports.
 */

import {
  addLot,
  daysBetween,
  heldQuantity,
  type Lot,
  type LotPiece,
  takeFromLots,
} from '../../common/lots/lot-book';
import { roundToScale } from '../../common/utils/money.util';

/** Marks a lot bought at no known price: its coins count, its cost does not. */
const UNPRICED = 'unpriced';
const isPriced = (lot: Lot | LotPiece): boolean => lot.ref !== UNPRICED;

export interface LotEvent {
  asset: string;
  /** ISO date; events are sorted by it before anything else happens. */
  date: string;
  direction: 'in' | 'out';
  /** Coin amount, positive. */
  amount: number;
  /**
   * What it was worth in the workspace currency at the time; null when no price
   * exists for its day (#692). The quantity still moves the lots: coins bought
   * at an unknown price are held at an unknown cost, coins sold at an unknown
   * price are gone all the same.
   */
  value: number | null;
  /**
   * Whose wallet it happened in. Only `disposalsByOwner` reads it: the
   * portfolio is the workspace's, but a tax return is a person's.
   */
  owner?: string | null;
  /**
   * A move between two members' wallets (#1215). It is no sale and no purchase:
   * the workspace view ignores it, like any other move. The per-person view
   * carries the lots it consumed (cost and acquisition date) from `owner` to
   * the receiving owner. This is a carry-over of what the coins cost, not an
   * opinion on how a jurisdiction taxes a gift or a transfer between persons.
   */
  carryTo?: { owner: string | null };
}

/**
 * One sale, matched against the purchases it consumed. `heldDays` is stated and
 * not judged: how long a coin must be held before a gain is taxed differently is
 * a question for the user's own tax authority, not for this file.
 */
export interface Disposal {
  /**
   * Identity of the sale within the report. Two sales of the same coin, the same
   * size, on the same day are ordinary — a fee paid twice in a day, for one — so
   * the sequence is what tells them apart.
   */
  id: string;
  asset: string;
  /** When it was sold. */
  date: string;
  /** Coins sold, as far as a purchase backs them. */
  amount: number;
  /** What they fetched. */
  proceeds: number;
  /** What those particular coins had cost. */
  cost: number;
  /** Proceeds minus cost. */
  gain: number;
  /** When the oldest consumed purchase was made; null when none did. */
  acquiredOn: string | null;
  /** Days between that purchase and this sale; null without a purchase. */
  heldDays: number | null;
  /**
   * Coins in this sale that no purchase backs — they arrived before the wallet
   * was connected, or beyond the history the explorer returns.
   */
  uncoveredAmount: number;
  /** What those unbacked coins fetched; a figure with no cost to set against. */
  uncoveredProceeds: number;
  /**
   * True when any part of the sale is unbacked. Such a row is not a finished
   * number: a tax return must not quietly treat the missing cost as zero.
   */
  costIncomplete: boolean;
  /**
   * Set when the sale has no price for its day (#692): the coins and the date are
   * known, what they fetched is not. Proceeds, cost and gain read 0 and count in
   * no total; the row is there so the sale is not missing from a return.
   */
  proceedsUnknown?: true;
}

export interface AssetBasis {
  asset: string;
  /** Coins still held according to the events. */
  quantity: number;
  /** What those coins cost. */
  cost: number;
  /** Cost per coin, or null when nothing is held. */
  avgCost: number | null;
  /** Gains and losses already taken, over every disposal in the events. */
  realized: number;
  /**
   * True when a disposal had no purchase behind it, or a lot or a sale has no
   * price: the basis or the realised gain is partial.
   */
  incomplete: boolean;
}

export interface BasisResult {
  byAsset: Map<string, AssetBasis>;
  /** Every sale in the events, oldest first. */
  disposals: Disposal[];
}

export function computeBasis(events: LotEvent[]): Map<string, AssetBasis> {
  return computeBasisWithDisposals(events).byAsset;
}

/**
 * The same first-in-first-out rule, run once per owner.
 *
 * A workspace's portfolio is one pile; a tax return is not. Two members each
 * holding ETH have each their own purchases, and matching one member's sale
 * against another's purchase would put a stranger's cost on a person's return.
 * Events nobody owns are grouped under `null`, which is as far as the data goes.
 */
export function disposalsByOwner(events: LotEvent[]): Map<string | null, Disposal[]> {
  if (events.some(event => event.carryTo)) {
    return disposalsByOwnerWithCarry(events);
  }
  const byOwner = new Map<string | null, LotEvent[]>();
  for (const event of events) {
    const owner = event.owner ?? null;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), event]);
  }
  const result = new Map<string | null, Disposal[]>();
  for (const [owner, ownEvents] of byOwner) {
    result.set(owner, computeBasisWithDisposals(ownEvents).disposals);
  }
  return result;
}

/**
 * The same, when coins moved from one member's wallet to another's: every
 * owner keeps their own lots, and a move takes the lots from the sender (oldest
 * first) and gives the receiver lots of the same cost and acquisition date. The
 * sender realises nothing. Coins no lot backs arrive as coins of unknown cost,
 * so the receiver's later sale is flagged incomplete rather than invented.
 */
function disposalsByOwnerWithCarry(events: LotEvent[]): Map<string | null, Disposal[]> {
  const books = new Map<string | null, Map<string, Book>>();
  const dust = new Map<Book, number>();
  const bookFor = (owner: string | null, asset: string, amount: number): Book => {
    const own = books.get(owner) ?? new Map<string, Book>();
    books.set(owner, own);
    const book = own.get(asset) ?? newBook();
    own.set(asset, book);
    dust.set(book, Math.max(dust.get(book) ?? 1e-18, amount * 1e-12));
    return book;
  };
  const usable = events.filter(event => event.amount > 0);
  // Dust grows with the largest amount an owner's asset ever moved, as in the single pass.
  for (const event of usable) {
    bookFor(event.owner ?? null, event.asset, event.amount);
    if (event.carryTo) {
      bookFor(event.carryTo.owner, event.asset, event.amount);
    }
  }
  const carry = (event: LotEvent): void => {
    const book = bookFor(event.owner ?? null, event.asset, 0);
    const taken = takeFromLots(book.lots, event.amount, 'fifo', dust.get(book));
    const receiver = bookFor((event.carryTo as { owner: string | null }).owner, event.asset, 0);
    for (const piece of taken.pieces) {
      addLot(receiver.lots, { ...piece });
    }
    if (taken.uncovered > 0) {
      addLot(receiver.lots, {
        quantity: taken.uncovered,
        unitCost: 0,
        date: event.date,
        ref: UNPRICED,
      });
    }
  };
  // The moves of one day run in the order of what they hand on, whatever order the
  // rows came in: A to B, then B to C. A move whose sender holds less than it sends
  // waits for the others; when none can be covered, the rest run as they came.
  const pending: LotEvent[] = [];
  const covered = (event: LotEvent): boolean => {
    const book = bookFor(event.owner ?? null, event.asset, 0);
    return heldQuantity(book.lots) >= event.amount - (dust.get(book) ?? 1e-18);
  };
  const flush = (): void => {
    while (pending.length > 0) {
      const ready = pending.findIndex(covered);
      carry(pending.splice(Math.max(ready, 0), 1)[0]);
    }
  };
  for (const event of [...usable].sort(compareEvents)) {
    if (event.carryTo) {
      if (pending.length > 0 && pending[0].date !== event.date) {
        flush();
      }
      pending.push(event);
      continue;
    }
    flush();
    const book = bookFor(event.owner ?? null, event.asset, 0);
    applyEvent(book, event, dust.get(book) ?? 1e-18);
  }
  flush();
  return new Map(
    [...books].map(([owner, own]) => [
      owner,
      [...own.values()]
        .flatMap(book => book.disposals)
        .sort((a, b) => a.date.localeCompare(b.date)),
    ]),
  );
}

interface Book {
  lots: Lot[];
  realized: number;
  incomplete: boolean;
  sequence: number;
  disposals: Disposal[];
}

const newBook = (): Book => ({
  lots: [],
  realized: 0,
  incomplete: false,
  sequence: 0,
  disposals: [],
});

/**
 * On one day, what came in is counted before what went out: rows carry only
 * the day, and a coin sold the day it was bought was bought first. A carry
 * between owners sits between the two, so the receiver can sell what arrived.
 */
const rank = (event: LotEvent): number => (event.direction === 'in' ? 0 : event.carryTo ? 1 : 2);
const compareEvents = (a: LotEvent, b: LotEvent): number =>
  a.date.localeCompare(b.date) || rank(a) - rank(b);

export function computeBasisWithDisposals(events: LotEvent[]): BasisResult {
  const byAsset = new Map<string, LotEvent[]>();
  for (const event of events) {
    // A move between members is no event of the workspace as a whole.
    if (!(event.amount > 0) || event.carryTo) {
      continue;
    }
    byAsset.set(event.asset, [...(byAsset.get(event.asset) ?? []), event]);
  }

  const result = new Map<string, AssetBasis>();
  const disposals: Disposal[] = [];
  for (const [asset, assetEvents] of byAsset) {
    const ordered = [...assetEvents].sort(compareEvents);
    // Float noise grows with the largest amount the asset ever moved: 0.3 − 0.1 − 0.2
    // is not quite zero, nor is what is left of a lot of a million after a big sale.
    const dust = Math.max(1e-18, Math.max(...ordered.map(event => event.amount)) * 1e-12);
    const book = newBook();
    for (const event of ordered) {
      applyEvent(book, event, dust);
    }
    disposals.push(...book.disposals);

    // Coins held at no known cost stay out of the basis; the holding then shows
    // fewer coins covered than the chain reports (`holdingGain`).
    const pricedLots = book.lots.filter(isPriced);
    const quantity = sum(pricedLots.map(lot => lot.quantity));
    const cost = sum(pricedLots.map(lot => lot.quantity * lot.unitCost));
    result.set(asset, {
      asset,
      quantity: round(quantity, 18),
      cost: roundToScale(cost),
      avgCost: quantity > 0 ? cost / quantity : null,
      realized: roundToScale(book.realized),
      incomplete: book.incomplete,
    });
  }
  return {
    byAsset: result,
    disposals: disposals.sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function applyEvent(book: Book, event: LotEvent, dust: number): void {
  const { asset } = event;
  if (event.direction === 'in') {
    book.lots.push(
      event.value === null
        ? { quantity: event.amount, unitCost: 0, date: event.date, ref: UNPRICED }
        : { quantity: event.amount, unitCost: event.value / event.amount, date: event.date },
    );
    return;
  }

  const taken = takeFromLots(book.lots, event.amount, 'fifo', dust);
  if (event.value === null) {
    // Proceeds unknown: the coins leave the lots and the sale is listed, but
    // no figure of it is counted.
    book.incomplete = true;
    book.sequence += 1;
    book.disposals.push(
      unpricedDisposal(`${asset}-${event.date}-${book.sequence}`, event, taken.oldest),
    );
    return;
  }
  const proceedsPerUnit = event.value / event.amount;
  const priced = taken.pieces.filter(isPriced);
  for (const piece of priced) {
    book.realized += piece.quantity * (proceedsPerUnit - piece.unitCost);
  }
  const unpricedTaken = taken.matched - sum(priced.map(piece => piece.quantity));
  const matched = taken.matched - unpricedTaken;
  const cost = sum(priced.map(piece => piece.quantity * piece.unitCost));
  const { oldest } = taken;
  // Sold more than we ever saw bought, or coins bought at no known price: the
  // rest has no basis to measure against.
  const uncovered = taken.uncovered + (unpricedTaken > dust ? unpricedTaken : 0);
  if (uncovered > 0) {
    book.incomplete = true;
  }
  // A sale is reported even when nothing backs it. Dropping it would hide
  // the one row a person most needs to look at before filing.
  if (matched > 1e-18 || uncovered > 0) {
    const proceeds = matched * proceedsPerUnit;
    book.sequence += 1;
    book.disposals.push({
      id: `${asset}-${event.date}-${book.sequence}`,
      asset,
      date: event.date,
      amount: round(matched, 18),
      proceeds: roundToScale(proceeds),
      cost: roundToScale(cost),
      gain: roundToScale(proceeds - cost),
      acquiredOn: oldest,
      heldDays: oldest ? daysBetween(oldest, event.date) : null,
      uncoveredAmount: round(uncovered, 18),
      uncoveredProceeds: roundToScale(uncovered * proceedsPerUnit),
      costIncomplete: uncovered > 0,
    });
  }
}

/** A sale with no price for its day: listed, flagged, and counted in no total. */
function unpricedDisposal(id: string, event: LotEvent, oldest: string | null): Disposal {
  return {
    id,
    asset: event.asset,
    date: event.date,
    amount: round(event.amount, 18),
    proceeds: 0,
    cost: 0,
    gain: 0,
    acquiredOn: oldest,
    heldDays: oldest ? daysBetween(oldest, event.date) : null,
    uncoveredAmount: 0,
    uncoveredProceeds: 0,
    costIncomplete: true,
    proceedsUnknown: true,
  };
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

// not money: coin amounts keep up to 18 decimals
function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
