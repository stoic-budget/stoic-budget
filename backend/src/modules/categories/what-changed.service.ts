import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Repository } from 'typeorm';
import type { CategorySummary, WhatChanged } from '../../contracts';
import { Category, CategoryType } from '../../entities/category.entity';
import { CategorySummaryService } from './category-summary.service';

const SHOWN_UP = 3;
const SHOWN_DOWN = 2;
/** Parallel category pages at a time; each one reads twelve months of rows. */
const AT_ONCE = 4;

interface Candidate {
  id: string;
  name: string;
  amount: number;
  usual: number;
  from: string;
}

/** The last full month against the usual month, or nothing when the category cannot say. */
function candidateOf(
  category: { id: string; name: string },
  summary: CategorySummary,
): Candidate | null {
  const full = summary.months.slice(0, -1);
  const last = full[full.length - 1];
  const used = full.filter(entry => entry.amount !== null && entry.amount !== 0);
  const usual = summary.averagePerMonth;
  if (summary.direction !== 'expense' || summary.missingRates.length > 0) return null;
  if (!last || last.amount === null || usual === null || usual <= 0 || used.length < 2) return null;
  return { ...category, amount: last.amount, usual, from: used[0].month };
}

/**
 * The card "What changed": top-level spending categories ranked by how far the
 * last full month sits from the category's usual month. Figures come from the
 * category page itself, so the two always agree.
 */
@Injectable()
export class WhatChangedService {
  constructor(
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    private readonly summaries: CategorySummaryService,
  ) {}

  async whatChanged(workspaceId: string, viewerMemberId: string | null): Promise<WhatChanged> {
    const roots = await this.categories.find({
      where: { workspaceId, type: CategoryType.EXPENSE, isEnabled: true },
      select: { id: true, name: true, parentId: true },
    });
    const top = roots.filter(category => !category.parentId);
    const found: Candidate[] = [];
    let currency = '';
    let month = '';
    for (let start = 0; start < top.length; start += AT_ONCE) {
      const batch = await Promise.all(
        top
          .slice(start, start + AT_ONCE)
          .map(async category => ({
            category,
            summary: await this.summaries.summary(workspaceId, category.id, viewerMemberId),
          })),
      );
      for (const { category, summary } of batch) {
        currency = summary.currency;
        month = summary.months[summary.months.length - 2]?.month ?? month;
        const candidate = candidateOf(category, summary);
        if (candidate) found.push(candidate);
      }
    }
    const change = (item: Candidate) => item.amount - item.usual;
    const item = ({ id, name, amount, usual }: Candidate) => ({ id, name, amount, usual });
    return {
      currency,
      month,
      from: found.map(entry => entry.from).sort()[0] ?? null,
      enough: found.length > 0,
      up: found
        .filter(entry => change(entry) > 0)
        .sort((a, b) => change(b) - change(a))
        .slice(0, SHOWN_UP)
        .map(item),
      down: found
        .filter(entry => change(entry) < 0)
        .sort((a, b) => change(a) - change(b))
        .slice(0, SHOWN_DOWN)
        .map(item),
    };
  }
}
