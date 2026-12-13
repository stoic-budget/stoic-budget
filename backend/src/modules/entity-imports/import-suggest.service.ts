import { Injectable } from '@nestjs/common';
import type { SuggestImportBody } from '../../contracts';
import { TRADE_COLUMNS } from './broker/broker-table';
import { parseImportDate, parseImportNumber } from './helpers/import-values';
import {
  headerMatchScore,
  IMPORT_TARGET_KINDS,
  type ImportTargetKind,
  normalizeHeader,
  TARGET_FIELDS,
  TARGET_HINTS,
} from './target-aliases';

export interface ImportSuggestion {
  target: ImportTargetKind | 'table';
  confidence: number;
  columns: Array<{ index: number; role: string | null }>;
  alternatives: Array<{ target: ImportTargetKind; confidence: number }>;
}

/** Below this the sheet is offered as a plain table, above it as an entity import. */
const TABLE_THRESHOLD = 0.35;

const PAYEE_DESCRIPTIONS = ['description', 'details', 'описание', 'назначение'];

type ColumnProfile = {
  index: number;
  header: string;
  numeric: number;
  dates: number;
  filled: number;
};

const profileColumns = (headers: string[], samples: string[][]): ColumnProfile[] =>
  headers.map((header, index) => {
    let numeric = 0;
    let dates = 0;
    let filled = 0;
    for (const row of samples) {
      const cell = String(row?.[index] ?? '').trim();
      if (!cell) {
        continue;
      }
      filled += 1;
      // A short whole number ("-40") is money, though the date reader accepts it.
      if (!/^[-+]?\d{1,4}$/.test(cell) && parseImportDate(cell)) {
        dates += 1;
      } else if (parseImportNumber(cell).value !== null) {
        numeric += 1;
      }
    }
    return { index, header, numeric, dates, filled };
  });

const typeFits = (profile: ColumnProfile, type: string): boolean => {
  if (!profile.filled) {
    return true;
  }
  if (type === 'number') {
    return profile.numeric / profile.filled >= 0.6;
  }
  if (type === 'date') {
    return profile.dates / profile.filled >= 0.6;
  }
  return true;
};

@Injectable()
export class ImportSuggestService {
  /** Greedy header → field assignment for one target; returns score and mapping. */
  private scoreTarget(
    kind: ImportTargetKind,
    profiles: ColumnProfile[],
  ): { score: number; columns: Map<number, string> } {
    const fields = TARGET_FIELDS[kind];
    const candidates: Array<{ index: number; key: string; score: number }> = [];
    for (const profile of profiles) {
      for (const field of fields) {
        const match = headerMatchScore(profile.header, field.aliases);
        if (match > 0 && typeFits(profile, field.type)) {
          candidates.push({ index: profile.index, key: field.key, score: match });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const columns = new Map<number, string>();
    const usedFields = new Set<string>();
    for (const candidate of candidates) {
      if (columns.has(candidate.index) || usedFields.has(candidate.key)) {
        continue;
      }
      columns.set(candidate.index, candidate.key);
      usedFields.add(candidate.key);
    }
    // A bank export often names the payee only in its description column.
    // Only a description: an id, a card type or a note is no payee.
    // Also when a notes column took the purpose first.
    const described = profiles.find(
      profile =>
        (columns.get(profile.index) ?? 'purpose') === 'purpose' &&
        headerMatchScore(profile.header, PAYEE_DESCRIPTIONS) > 0,
    );
    if (kind === 'transactions' && !usedFields.has('merchant') && described) {
      if (columns.get(described.index) === 'purpose') {
        usedFields.delete('purpose');
      }
      columns.set(described.index, 'merchant');
      usedFields.add('merchant');
    }
    const required = fields.filter(field => field.required);
    const requiredHit = required.filter(field => usedFields.has(field.key)).length;
    if (requiredHit < required.length) {
      // A target missing a required column cannot be imported; keep it as a weak alternative.
      return { score: (requiredHit / Math.max(required.length, 1)) * 0.3, columns };
    }
    const hintHits = profiles.filter(profile =>
      TARGET_HINTS[kind].some(hint =>
        normalizeHeader(profile.header).includes(normalizeHeader(hint)),
      ),
    ).length;
    const coverage = usedFields.size / fields.length;
    const score = 0.5 + coverage * 0.3 + Math.min(hintHits, 3) * 0.07;
    return { score: Math.min(score, 0.99), columns };
  }

  suggest(dto: SuggestImportBody): ImportSuggestion {
    const headers = dto.headers.map(header => String(header ?? ''));
    const samples = dto.samples ?? [];
    const profiles = profileColumns(headers, samples);
    const scored = IMPORT_TARGET_KINDS.map(kind => ({
      kind,
      ...this.scoreTarget(kind, profiles),
    })).sort((a, b) => b.score - a.score);
    // A broker's PDF this app read into trades keeps its own header, whatever few rows it has.
    const own = headers.join('|') === TRADE_COLUMNS.join('|');
    const best = own ? (scored.find(item => item.kind === 'trades') ?? scored[0]) : scored[0];
    const sure = own || best.score >= TABLE_THRESHOLD;
    return {
      target: sure ? best.kind : 'table',
      confidence: Number(best.score.toFixed(2)),
      columns: profiles.map(profile => ({
        index: profile.index,
        role: sure ? (best.columns.get(profile.index) ?? null) : null,
      })),
      alternatives: scored.slice(1, 3).map(item => ({
        target: item.kind,
        confidence: Number(item.score.toFixed(2)),
      })),
    };
  }
}
