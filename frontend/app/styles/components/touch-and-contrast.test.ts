// @vitest-environment node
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

/** The touch rules only: what is inside `@media (pointer: coarse)` blocks. */
const touch = (() => {
  const source = css('components/_touch.scss');
  const blocks: string[] = [];
  let at = source.indexOf('@media (pointer: coarse)');
  while (at >= 0) {
    let depth = 0;
    let end = source.indexOf('{', at);
    const start = end + 1;
    for (; end < source.length; end++) {
      depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0;
      if (depth === 0) {
        break;
      }
    }
    blocks.push(source.slice(start, end));
    at = source.indexOf('@media (pointer: coarse)', end);
  }
  return blocks.join('\n');
})();

/** How far a hit area reaches past the control, from `inset: -10px` / `inset: -6px 0`. */
function reach(selector: string): { x: number; y: number } {
  const inset = rule(touch, `${selector}::after`).inset.split(/\s+/).map(v => -Number.parseFloat(v));
  const [top, right = top, bottom = top, left = right] = inset;
  return { x: left + right, y: top + bottom };
}

// The controls the issue measured on a phone, with the size they are drawn at.
const GROWN = [
  { name: 'Previous / Next year', selector: '.seneca-dashboard__year-btn', width: 24, height: 24 },
  { name: 'Hide for a week', selector: '.seneca-attention__snooze', width: 24, height: 24 },
  { name: 'Edit Budget / Delete', selector: '.seneca-budget-card__actions > .MuiIconButton-root', width: 26, height: 26 },
  // 30px inside the outlined button's border: the hit area is measured from there.
  { name: 'Goal actions', selector: '.seneca-goal-card__actions > .MuiButton-root', width: FINGER, height: 30 },
  { name: 'Transactions: N', selector: '.seneca-stmt-list-item__rows-toggle', width: FINGER, height: 15 },
  { name: 'Confirm all', selector: '.seneca-review-group__confirm', width: 66, height: 28 },
];

describe('tap targets on a touch screen', () => {
  it.each(GROWN)('$name: the hit area is at least 44 × 44', ({ selector, width, height }) => {
    const grown = reach(selector);
    expect(width + grown.x).toBeGreaterThanOrEqual(FINGER);
    expect(height + grown.y).toBeGreaterThanOrEqual(FINGER);
  });

  it('the month tabs and the plugin icons are drawn 44 px on a touch screen', () => {
    expect(rule(touch, '.seneca-dashboard__month-chips .seneca-chip')['min-height']).toBe('44px');
    expect(rule(touch, '.seneca-plugin-shortcuts')['--plugin-icon']).toBe('44px');
  });
});
