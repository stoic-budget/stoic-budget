import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { fromMinor } from '../../common/utils/money.util';
import { pricingDecimalsOf, roundPriced } from '../../contracts/money/pricing';
import type { CreditNote } from '../../entities/credit-note.entity';
import { CreditNoteLineItem } from '../../entities/credit-note-line-item.entity';
import type { Invoice } from '../../entities/invoice.entity';
import type { InvoiceLineItem } from '../../entities/invoice-line-item.entity';
import {
  docDecimals,
  documentLines,
  lineAmount,
  priceEach,
  priceLines,
  totalsOf,
} from './invoice-pricing';

/** One invoice's share of a credit note, resolved against what it can carry. */
export interface ResolvedApplication {
  invoice: Invoice;
  lines: InvoiceLineItem[];
  /** How much of the invoice is credited, as a share of its total. */
  factor: number;
  /** What the note takes off this invoice: what was asked, never more than is left on it. */
  target: number;
}

/**
 * The note's lines for one invoice. A whole credit copies them as they are. A
 * partial one scales each line's amount, not its unit price, into one unit:
 * 1000 × 0.50 scaled to a quarter would round the price 0.125 to 0.13 and
 * credit 130 of the 125 asked, and 5000 × 0.02 would round to nothing (#617).
 */
export function creditedLines(
  application: ResolvedApplication,
  prefix: string,
  decimals: 0 | 2 = 2,
): Array<Partial<CreditNoteLineItem>> {
  const whole = application.factor === 1;
  const unit = decimals === 0 ? 1 : 100;
  const scaled = scaledCents(
    application.lines.map(
      line => Number(line.quantity) * Number(line.unitPrice) * application.factor,
    ),
    unit,
  );
  return application.lines.flatMap((line, index) => {
    const unitPrice = whole ? Number(line.unitPrice) : scaled[index] / unit;
    if (unitPrice === 0) {
      return [];
    }
    return [
      {
        // Named after the invoice it comes off, so a note covering three
        // invoices reads line by line.
        description: `${prefix}${line.description}`,
        quantity: whole ? Number(line.quantity) : 1,
        unitPrice,
        taxRateId: line.taxRateId,
        categoryId: line.categoryId,
        unitCode: whole ? (line.unitCode ?? 'C62') : 'C62',
        adjustmentPercent: line.adjustmentPercent ?? null,
      },
    ];
  });
}

/**
 * Amounts to whole cents (or whole units of a yen document) that add up to their own rounded sum: each is cut to
 * the cent and the cents left over go to the largest remainders, so rounding
 * every line on its own cannot add up to a half cent per line.
 */
function scaledCents(amounts: number[], unit = 100): number[] {
  const exact = amounts.map(amount => amount * unit);
  const cents = exact.map(value => Math.floor(value + 1e-9));
  let left =
    Math.round(exact.reduce((sum, value) => sum + value, 0)) - cents.reduce((a, b) => a + b, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, rest: value - cents[index] }))
    .sort((a, b) => b.rest - a.rest);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    cents[index] += 1;
    left -= 1;
  }
  return cents;
}

/**
 * Moves the largest line's price until a partial credit's lines add up to its
 * target once each line's tax has been rounded. Never above the target; a cent
 * below when a tax step makes the exact sum unreachable.
 */
export async function fitToTarget(
  manager: EntityManager,
  lines: CreditNoteLineItem[],
  pricesIncludeTax: boolean,
  target: number,
  version = 1,
  decimals: 0 | 2 = 2,
): Promise<void> {
  const smallest = decimals === 0 ? 1 : 0.01;
  // A line given away comes to nothing whatever its price: moving it would change no total.
  const paying = lines.filter(line => lineAmount(line, decimals) !== 0);
  const last = paying.reduce<CreditNoteLineItem | undefined>(
    (largest, line) =>
      !largest || Number(line.unitPrice) > Number(largest.unitPrice) ? line : largest,
    undefined,
  );
  if (!last) return;
  let best: { unitPrice: number; gap: number } | null = null;
  for (let step = 0; step < 8; step++) {
    const priced = await priceLines(manager, lines, pricesIncludeTax, version, decimals);
    const gap = roundPriced(target - totalsOf(priced).total, decimals);
    const unit = Number(last.unitPrice);
    if (gap >= 0 && (!best || gap < best.gap)) best = { unitPrice: unit, gap };
    if (gap === 0) break;
    // How much of the line's price reaches its total (tax, discount), to move by the right step.
    const reach = unit > 0 ? fromMinor(priced[lines.indexOf(last)].grossMinor) / unit : 1;
    const move = roundPriced(gap / (reach || 1), decimals) || (gap > 0 ? smallest : -smallest);
    if (unit + move <= 0) break;
    last.unitPrice = roundPriced(unit + move, decimals);
  }
  last.unitPrice = best?.unitPrice ?? last.unitPrice;
}

/** A credit note's invoices priced each on its own, in the note's own pricing rules. */
export const noteEach = (
  manager: EntityManager,
  groups: Array<{ lines: CreditNoteLineItem[] }>,
  note: CreditNote,
) => priceEach(manager, groups, note.pricesIncludeTax, note.pricingVersion, docDecimals(note));

/** The note's lines as the document prints them. */
export const noteLines = (manager: EntityManager, lines: CreditNoteLineItem[], note: CreditNote) =>
  documentLines(manager, lines, note.pricesIncludeTax, note.pricingVersion, docDecimals(note));

/** The invoice number a credited line carries, so the client can match it. */
const linePrefix = (application: ResolvedApplication): string =>
  `${application.invoice.invoiceNumber ?? application.invoice.id}: `;

/** The note's lines, kept grouped by the invoice they came off. */
export async function copyNoteLines(
  manager: EntityManager,
  note: CreditNote,
  resolved: ResolvedApplication[],
): Promise<Array<{ application: ResolvedApplication; lines: CreditNoteLineItem[] }>> {
  const repo = manager.getRepository(CreditNoteLineItem);
  const groups: Array<{ application: ResolvedApplication; lines: CreditNoteLineItem[] }> = [];
  let sortOrder = 0;
  const decimals = docDecimals(note);
  for (const application of resolved) {
    const rows = creditedLines(application, linePrefix(application), decimals).map(line =>
      repo.create({ ...line, creditNoteId: note.id, sortOrder: sortOrder++ }),
    );
    if (application.factor !== 1) {
      const { pricesIncludeTax, pricingVersion } = note;
      await fitToTarget(
        manager,
        rows,
        pricesIncludeTax,
        application.target,
        pricingVersion,
        decimals,
      );
    }
    groups.push({ application, lines: await repo.save(rows) });
  }
  return groups;
}

/**
 * One note covers invoices of one client, one currency and one way of pricing (tax in the price or
 * on top, whole or hundredth units): it prices every line one way, so a gross invoice read as net,
 * or a hundredths invoice read in whole yen, would be over-credited.
 */
export function assertOneKind(resolved: ResolvedApplication[]): void {
  const many = (pick: (invoice: Invoice) => unknown): boolean =>
    new Set(resolved.map(row => pick(row.invoice))).size > 1;
  if (many(invoice => invoice.clientId)) {
    throw new BadRequestException(appError('CREDIT_NOTE_MIXED_CLIENTS'));
  }
  if (many(invoice => invoice.currency.toUpperCase())) {
    throw new BadRequestException(appError('CREDIT_NOTE_MIXED_CURRENCIES'));
  }
  if (many(invoice => invoice.pricesIncludeTax)) {
    throw new BadRequestException(appError('CREDIT_NOTE_MIXED_TAX_MODES'));
  }
  // The note is priced one way: invoices whose units differ (whole yen against hundredths) or whose
  // rounding differs (version 1 rounds a half cent up, later ones away from zero) would take the first's.
  if (
    many(invoice => pricingDecimalsOf(invoice.currency, invoice.pricingVersion)) ||
    many(invoice => (invoice.pricingVersion >= 2 ? 2 : 1))
  ) {
    throw new BadRequestException(appError('CREDIT_NOTE_MIXED_PRICING'));
  }
}
