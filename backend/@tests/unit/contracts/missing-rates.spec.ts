import fs from 'node:fs';
import path from 'node:path';
import { GAP_CODE_KEYS } from '../../../src/common/utils/gap-log';
import * as contracts from '../../../src/contracts';
import { NOT_RATE_DEPENDENT } from './not-rate-dependent';

/**
 * The contract rule: a response that can be missing a rate carries `missing`, each gap with its
 * currency and first day, so every "Set a rate" link can name the day.
 */
const SRC = path.join(__dirname, '../../../src');
const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const at = path.join(dir, entry.name);
    return entry.isDirectory() ? files(at) : [at];
  });

const requests = new Set(
  [...files(path.join(SRC, 'contracts/requests')), path.join(SRC, 'contracts/common/requests.ts')]
    .map(file => fs.readFileSync(file, 'utf8'))
    .flatMap(text => [...text.matchAll(/export const (\w+)/g)].map(match => match[1])),
);

/** Every exported schema that is not a request. */
const exported = Object.entries(contracts as Record<string, unknown>).filter(
  ([name, schema]) => (schema as { ast?: unknown })?.ast && !requests.has(name),
);

/** The schemas the controllers answer with, by the name they are exported under. */
const answered = new Set(
  files(path.join(SRC, 'modules'))
    .filter(file => file.endsWith('.controller.ts'))
    .flatMap(file => {
      const text = fs.readFileSync(file, 'utf8');
      const aliases = new Map(
        [...text.matchAll(/\b(\w+) as (\w+)\b/g)].map(match => [match[2], match[1]]),
      );
      return [...text.matchAll(/@SchemaResponse\(\s*(?:Schema\.\w+\()?\s*(?:\w+\.)?(\w+)/g)].map(
        match => aliases.get(match[1]) ?? match[1],
      );
    }),
);

type Node = {
  _tag: string;
  types?: Node[];
  propertySignatures?: Array<{ name: PropertyKey; type: Node }>;
  indexSignatures?: Array<{ type: Node }>;
  elements?: Node[];
  rest?: Node[];
  thunk?: () => Node;
  checks?: Array<{ annotations?: { expected?: string } }>;
};

const isMoney = (node: Node): boolean =>
  node._tag === 'Number' ||
  (node._tag === 'String' && String(node.checks?.[0]?.annotations?.expected).includes('-?\\d+('));

const isGapList = (node: Node): boolean => {
  const types = node._tag === 'Union' ? (node.types ?? []) : [node];
  return types
    .filter(type => type._tag === 'Arrays')
    .some(type => {
      const names = (type.rest?.[0]?.propertySignatures ?? []).map(property => String(property.name));
      return names.includes('currency') && names.includes('firstDay');
    });
};

/** `bare`: structs naming currencies without `missing`. `open`: nullable figures outside one. */
function inspect(ast: Node) {
  const bare = new Set<string>();
  const open = new Set<string>();
  const walk = (node: Node, at: string, covered: boolean, seen: Set<Node>) => {
    if (seen.has(node)) return;
    const next = new Set(seen).add(node);
    const down = (child: Node, to: string, inside = covered) => walk(child, to, inside, next);
    if (node._tag === 'Union') {
      const nullable = node.types?.some(type => type._tag === 'Null');
      if (nullable && !covered && node.types?.some(isMoney)) open.add(at);
      for (const type of node.types ?? []) down(type, at);
    } else if (node._tag === 'Objects') {
      const keys = (node.propertySignatures ?? []).map(property => String(property.name));
      // `missing` by shape, not by name: other contracts use the word for other things.
      const has = (node.propertySignatures ?? []).some(
        property => String(property.name) === 'missing' && isGapList(property.type),
      );
      if (!has && GAP_CODE_KEYS.some(key => keys.includes(key))) bare.add(at || '.');
      for (const property of node.propertySignatures ?? []) {
        down(property.type, `${at}.${String(property.name)}`, covered || has);
      }
      for (const index of node.indexSignatures ?? []) down(index.type, `${at}.*`, covered || has);
    } else if (node._tag === 'Arrays') {
      for (const type of [...(node.elements ?? []), ...(node.rest ?? [])]) down(type, `${at}[]`);
    } else if (node._tag === 'Suspend' && node.thunk) {
      down(node.thunk(), at);
    }
  };
  walk(ast, '', false, new Set());
  return { bare: [...bare], open: [...open].sort() };
}

const astOf = (schema: unknown) => (schema as { ast: Node }).ast;

describe('responses that can lack an exchange rate', () => {
  it('carry `missing` wherever they name a currency without one', () => {
    const bare = exported.flatMap(([name, schema]) =>
      inspect(astOf(schema)).bare.map(at => `${name} ${at}`),
    );
    expect(bare).toEqual([]);
  });

  it('carry `missing` for every nullable figure, or say why a rate has no part in it', () => {
    const open = Object.fromEntries(
      exported
        .filter(([name]) => answered.has(name))
        .map(([name, schema]) => [name, inspect(astOf(schema)).open.join(' ')])
        .filter(([, paths]) => paths !== ''),
    );
    const allowed = Object.fromEntries(
      Object.values(NOT_RATE_DEPENDENT).flatMap(group => Object.entries(group)),
    );
    // A new nullable figure fails here until it carries `missing` or is listed; so does a stale line.
    expect(open).toEqual(allowed);
  });

  it('reads the controllers and the contracts it claims to', () => {
    expect(answered.size).toBeGreaterThan(300);
    expect(exported.length).toBeGreaterThan(answered.size);
  });
});
