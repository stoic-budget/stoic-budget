// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from 'sass';
import { describe, expect, it } from 'vitest';

// jsdom has no layout, stylesheet or media queries, so these checks read the compiled
// stylesheets: the colours a person reads, and the hit areas a finger gets on a phone.
const STYLES = path.resolve(__dirname, '..');
const css = (file: string): string =>
  compile(path.join(STYLES, file)).css.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * What a selector gets from a stylesheet: the declarations of every rule whose selector
 * list names it exactly, later rules winning, as in the cascade.
 */
function rule(source: string, selector: string): Record<string, string> {
  const declarations: Record<string, string> = {};
  let found = false;
  for (const [, prelude, body] of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // A statement before the rule (`@charset "UTF-8";`) is not part of its selector.
    const selectors = prelude.split(';').pop() ?? '';
    if (!selectors.split(',').some(one => one.trim() === selector)) {
      continue;
    }
    found = true;
    for (const line of body.split(';')) {
      const at = line.indexOf(':');
      if (at > 0) {
        declarations[line.slice(0, at).trim()] = line.slice(at + 1).trim();
      }
    }
  }
  if (!found) {
    throw new Error(`no rule for ${selector}`);
  }
  return declarations;
}

// ── Contrast ──
type Rgba = [number, number, number, number];

function parseColour(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(value);
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(',').map(part => part.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  }
  throw new Error(`not a colour: ${value}`);
}

const over = ([r, g, b, a]: Rgba, [br, bg, bb]: Rgba): Rgba => [
  r * a + br * (1 - a),
  g * a + bg * (1 - a),
  b * a + bb * (1 - a),
  1,
];

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(text: Rgba, background: Rgba): number {
  const [high, low] = [luminance(text), luminance(background)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

const globals = css('themes/_globals.scss');
const themes = { light: rule(globals, ':root'), dark: rule(globals, '.dark') };

/** A declared colour in one theme: a theme variable resolved, or the colour itself. */
function themed(value: string, theme: keyof typeof themes): Rgba {
  const variable = /^var\((--[\w-]+)\)$/.exec(value);
  return parseColour(variable ? themes[theme][variable[1]] : value);
}

/** The colours a theme paints on an element: the dark rule, when there is one, wins. */
function painted(source: string, selector: string, theme: keyof typeof themes) {
  const base = rule(source, selector);
  if (theme === 'light') {
    return base;
  }
  try {
    return { ...base, ...rule(source, `.dark ${selector}`) };
  } catch {
    return base;
  }
}

describe('text contrast', () => {
  it.each(['light', 'dark'] as const)(
    'the Getting started "Next" chip reads at 4.5:1 or more in %s',
    theme => {
      const chip = painted(css('components/_dashboard.scss'), '.seneca-getting-started__next', theme);
      // The chip sits on the card; a see-through fill is laid over it first.
      const card = themed('var(--card)', theme);
      const fill = over(themed(chip.background, theme), card);
      expect(contrast(themed(chip.color, theme), fill)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['light', 'dark'] as const)('a Review tab count of 0 reads at 4.5:1 or more in %s', theme => {
    const zero = painted(css('components/_statements.scss'), '.seneca-review-tab-count--zero', theme);
    for (const surface of ['var(--background)', 'var(--card)']) {
      expect(contrast(themed(zero.color, theme), themed(surface, theme))).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});

// ── Tap targets on a phone ──
const FINGER = 44;
const COARSE = '@media (pointer: coarse)';

/** A stylesheet split in two: what only touch screens get, and everything else. */
function byPointer(source: string): { coarse: string; rest: string } {
  const coarse: string[] = [];
  let rest = '';
  let from = 0;
  let at = source.indexOf(COARSE);
  while (at >= 0) {
    let end = source.indexOf('{', at);
    const start = end + 1;
    for (let depth = 0; end < source.length; end++) {
      depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0;
      if (depth === 0) {
        break;
      }
    }
    coarse.push(source.slice(start, end));
    rest += source.slice(from, at);
    from = end + 1;
    at = source.indexOf(COARSE, from);
  }
  return { coarse: coarse.join('\n'), rest: rest + source.slice(from) };
}

const touchSheet = byPointer(css('components/_touch.scss'));
const touch = touchSheet.coarse;
const px = (value: string | undefined): number => Number.parseFloat(value ?? 'NaN');

/** How far a hit area reaches past the control, from `inset: -10px` / `inset: -7px 0`. */
function reach(selector: string): { x: number; y: number } {
  const inset = rule(touch, `${selector}::after`).inset.split(/\s+/).map(v => -px(v));
  const [top, right = top, bottom = top, left = right] = inset;
  return { x: left + right, y: top + bottom };
}

/** The size of the icon inside an MUI small IconButton (5px padding around it), from its component. */
function smallIconButton(file: string, className: string): number {
  const source = readFileSync(path.resolve(__dirname, '../../..', file), 'utf8');
  const icon = /size=\{(\d+)\}/.exec(source.slice(source.indexOf(className)));
  return 5 + Number(icon?.[1]) + 5;
}

const yearButton = rule(css('components/_dashboard.scss'), '.seneca-dashboard__year-btn');

// The controls the issue measured on a phone that keep their look and get an invisible
// hit area, with the size they are drawn at.
const RINGED = [
  {
    name: 'Previous / Next year',
    selector: '.seneca-dashboard__year-btn',
    width: px(yearButton.width),
    height: px(yearButton.height),
  },
  {
    name: 'Hide for a week',
    selector: '.seneca-attention__snooze',
    ...square(smallIconButton('app/components/insights/AlertBanner.tsx', 'seneca-attention__snooze')),
  },
  {
    name: 'Edit Budget / Delete',
    selector: '.seneca-budget-card__actions > .MuiIconButton-root',
    ...square(
      smallIconButton('app/(main)/budgets/components/BudgetCard.tsx', 'seneca-budget-card__actions'),
    ),
  },
  // An MUI small button: 30px inside the outlined one's border, where the hit area is measured from.
  { name: 'Goal actions', selector: '.seneca-goal-card__actions > .MuiButton-root', width: FINGER, height: 30 },
];

function square(size: number): { width: number; height: number } {
  return { width: size, height: size };
}

// Neighbours side by side (or wrapped rows) whose hit areas must not reach into each other.
const SPACED = [
  { name: 'Edit Budget / Delete', box: '.seneca-budget-card__actions', control: RINGED[2], gap: 'gap', axis: 'x' },
  { name: 'goal action rows', box: '.seneca-goal-card__actions', control: RINGED[3], gap: 'row-gap', axis: 'y' },
] as const;

// Controls whose own box is 44px tall on a touch screen: in a scrolling strip that would
// clip a ring, or next to a row that opens on a tap, which a ring would take taps from.
const TALL = [
  '.seneca-dashboard__month-chips .seneca-chip',
  '.seneca-stmt-list-item__rows-toggle',
  '.seneca-review-group__confirm',
];

describe('tap targets on a touch screen', () => {
  it.each(RINGED)('$name: the hit area is at least 44 × 44', ({ selector, width, height }) => {
    const grown = reach(selector);
    expect(width + grown.x).toBeGreaterThanOrEqual(FINGER);
    expect(height + grown.y).toBeGreaterThanOrEqual(FINGER);
  });

  it.each(RINGED)('$name: the hit area is drawn by the shared rule', ({ selector }) => {
    expect(rule(touch, selector).position).toBe('relative');
    const after = rule(touch, `${selector}::after`);
    expect(after.content).toBe('""');
    expect(after.position).toBe('absolute');
  });

  it.each(SPACED)('$name: neighbouring hit areas do not overlap', ({ box, control, gap, axis }) => {
    const grown = reach(control.selector);
    // Each side of the gap is covered by one ring: two of them have to fit into it.
    expect(px(rule(touch, `${box}${box}`)[gap])).toBeGreaterThanOrEqual(grown[axis]);
  });

  it.each(TALL)('%s is itself 44 px tall', selector => {
    expect(rule(touch, selector)['min-height']).toBe('44px');
  });

  it('the plugin icons are 44 px', () => {
    expect(rule(touch, '.seneca-plugin-shortcuts')['--plugin-icon']).toBe('44px');
  });

  it('nothing changes for a mouse', () => {
    const desktop = [
      touchSheet.rest,
      byPointer(css('components/_dashboard.scss')).rest,
      byPointer(css('components/_statements.scss')).rest,
    ].join('\n');
    for (const selector of [...TALL, ...RINGED.map(control => control.selector)]) {
      expect(() => rule(desktop, `${selector}::after`)).toThrow();
      const found = (() => {
        try {
          return rule(desktop, selector);
        } catch {
          return {};
        }
      })();
      expect(found['min-height']).not.toBe('44px');
    }
    expect(desktop).not.toMatch(/--plugin-icon:\s*44px/);
    expect(desktop).not.toMatch(/\.seneca-budget-card__actions|\.seneca-goal-card__actions/);
  });
});
