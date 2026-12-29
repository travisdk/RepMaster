import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCENTS, BOARD_COLORS, resolveTheme } from '../../src/core/appearance';
import { BRUSHES } from '../../src/core/boardMarks';
import { RANK_OPACITY } from '../../src/core/engineArrows';
import type { BrushName } from '../../src/core/boardMarks';

/** The colours are read from the style sheet itself, so what is checked here is what is shown. */
const css = readFileSync(join(__dirname, '../../src/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function block(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const escaped = selector.replace(/[[\]']/g, '\\$&');
  for (const m of css.matchAll(new RegExp(`(?:^|\\n)\\s*${escaped} \\{([^}]*)\\}`, 'g')))
    for (const v of m[1]!.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[v[1]!] = v[2]!.trim();
  return out;
}

/** The variables on the root element, in the order the cascade applies them. */
function colours(theme: 'light' | 'dark', accent: string) {
  const dark = theme === 'dark';
  return {
    ...block(':root'),
    ...(dark ? block(":root[data-theme='dark']") : {}),
    ...block(`:root[data-accent='${accent}']`),
    ...(dark ? block(`:root[data-theme='dark'][data-accent='${accent}']`) : {}),
  };
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
};
/** color-mix(in srgb, a share, b) */
const mix = (a: Rgb, b: Rgb, share: number) => a.map((x, i) => x * share + b[i]! * (1 - share)) as Rgb;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((x) => {
    const s = x / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe.each(['light', 'dark'] as const)('%s theme', (theme) => {
  it.each(ACCENTS)('has text contrast of at least 4.5:1 with the %s accent', (accent) => {
    const v = colours(theme, accent);
    const c = (name: string) => rgb(v[name]!);
    const pairs: [string, Rgb, Rgb][] = [];
    const add = (text: string, on: string) => pairs.push([`${text} on ${on}`, c(text), c(on)]);
    for (const ground of ['bg', 'surface', 'surface-2']) {
      for (const text of ['text', 'muted', 'accent-strong', 'danger', 'inaccuracy', 'mistake', 'blunder']) add(text, ground);
    }
    add('text', 'accent-soft');
    add('muted', 'accent-soft');
    add('accent-strong', 'accent-soft');
    add('on-accent', 'accent');
    add('on-accent', 'accent-strong');
    add('on-danger', 'danger');
    add('stuck-fg', 'stuck-bg');
    for (const side of ['white', 'draw', 'black']) add(`wdl-${side}-text`, `wdl-${side}`);
    // tinted backgrounds made from two colours
    pairs.push(['wrong answer', c('danger'), mix(c('danger'), c('surface'), 0.15)]);
    for (const share of [0.14, 0.16]) pairs.push([`badge ${share}`, c('accent-strong'), mix(c('accent'), c('surface'), share)]);

    expect(pairs.filter(([, a, b]) => contrast(a, b) < 4.5).map(([name, a, b]) => `${name}: ${contrast(a, b).toFixed(2)}`)).toEqual([]);
  });
});

describe.each(['light', 'dark'] as const)('board coordinates, %s theme', (theme) => {
  it.each(BOARD_COLORS)('have a contrast of at least 3:1 with their square on the %s board', (board) => {
    const dark = theme === 'dark' ? block(`:root[data-theme='dark'][data-board='${board}']`) : {};
    const v = { ...block(`:root[data-board='${board}']`), ...dark };
    // the squares, from the rule that paints the board: the light colour, and the dark one laid over it
    const painted = css.match(new RegExp(`\\[data-board='${board}'\\] \\.board cg-board[^{]*\\{ background-color: (#\\w+); background-image: conic-gradient\\((#\\w+)`));
    expect(painted, 'the rule that paints the board').not.toBeNull();
    const [, light, darkSquare] = painted!;
    for (const [name, square] of [['coord-on-light', light], ['coord-on-dark', darkSquare]] as const)
      expect(contrast(rgb(v[name]!), rgb(square!)), name).toBeGreaterThanOrEqual(3);
  });
});

/** The two squares of a board, from the rule that paints it: the light colour, and the dark one laid over it. */
function squares(board: string): [Rgb, Rgb] {
  const painted = css.match(new RegExp(`\\[data-board='${board}'\\] \\.board cg-board[^{]*\\{ background-color: (#\\w+); background-image: conic-gradient\\((#\\w+)`));
  expect(painted, 'the rule that paints the board').not.toBeNull();
  return [rgb(painted![1]!), rgb(painted![2]!)];
}

function marksOf(theme: 'light' | 'dark', board: string) {
  return {
    ...block(':root'),
    ...block(`:root[data-board='${board}']`),
    ...(theme === 'dark' ? block(`:root[data-theme='dark'][data-board='${board}']`) : {}),
  };
}

/** A translucent `rgba()` colour laid over an opaque one. */
function over(rgba: string, ground: Rgb): Rgb {
  const [r, g, b, a] = rgba.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
  return mix([r, g, b], ground, a);
}

/** How different two colours look (CIELAB distance): a mark on a square is a change of hue as much as of lightness. */
function deltaE(a: Rgb, b: Rgb) {
  const lab = (c: Rgb) => {
    const [r, g, bl] = c.map((x) => {
      const s = x / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as Rgb;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
}

describe.each(['light', 'dark'] as const)('arrows and square marks, %s theme', (theme) => {
  /**
   * An arrow is its colour inside a rim. It stands out from a square when the rim or the colour does, and it is seen as a
   * coloured arrow when the colour stands out from the rim: both are asked for, 4.5:1 for the main arrow and 3:1 for the rest.
   */
  it.each(BOARD_COLORS)('every arrow stands out on both squares of the %s board', (board) => {
    const v = marksOf(theme, board);
    const opacity = Number(v['mark-opacity']);
    const failures: string[] = [];
    for (const name of Object.keys(BRUSHES) as BrushName[]) {
      const need = name === 'main' ? 4.5 : 3;
      for (const [kind, square] of squares(board).map((q, i) => [i ? 'dark' : 'light', q] as const)) {
        const rim = mix(rgb(v['mark-rim']!), square, opacity);
        const fill = mix(rgb(v[`mark-${name}`]!), square, opacity);
        const edge = Math.max(contrast(rim, square), contrast(fill, square));
        if (edge < need) failures.push(`${name} on ${kind} square: ${edge.toFixed(2)}`);
        if (contrast(fill, rim) < need) failures.push(`${name} against its rim on ${kind} square: ${contrast(fill, rim).toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it.each(BOARD_COLORS)('arrows of different meaning differ in lightness on the %s board', (board) => {
    const v = marksOf(theme, board);
    const light = (name: BrushName) => luminance(rgb(v[`mark-${name}`]!)) + 0.05;
    const apart: [BrushName, BrushName][] = [['main', 'played'], ['main', 'second'], ['yellow', 'green'], ['yellow', 'red'], ['green', 'red']];
    for (const [a, b] of apart) expect(Math.max(light(a), light(b)) / Math.min(light(a), light(b)), `${a} and ${b}`).toBeGreaterThanOrEqual(1.25);
  });

  // a suggestion's fill is faded by its rank inside a rim of full strength; the best is asked for 4.5:1, the others 3:1
  it.each(BOARD_COLORS)('the suggestion arrows of every rank stand out on the %s board', (board) => {
    const v = marksOf(theme, board);
    for (const [rank, opacity] of RANK_OPACITY.entries()) {
      for (const square of squares(board)) {
        const rim = rgb(v['mark-rim']!);
        const fill = mix(rgb(v['mark-main']!), square, opacity);
        const need = rank === 0 ? 4.5 : 3;
        expect(Math.max(contrast(rim, square), contrast(fill, square)), `rank ${rank + 1} on its square`).toBeGreaterThanOrEqual(need);
        expect(contrast(fill, rim), `rank ${rank + 1} against its rim`).toBeGreaterThanOrEqual(need);
      }
    }
  });

  it.each(BOARD_COLORS)('the last move and the chosen square show on the %s board', (board) => {
    const v = marksOf(theme, board);
    for (const square of squares(board)) {
      const last = over(v['sq-last']!, square);
      const chosen = over(v['sq-selected']!, square);
      expect(deltaE(last, square), 'last move').toBeGreaterThanOrEqual(25);
      expect(deltaE(chosen, square), 'chosen square').toBeGreaterThanOrEqual(25);
      expect(deltaE(last, chosen), 'last move and chosen square').toBeGreaterThanOrEqual(20);
    }
  });
});

it('the style sheet draws every brush', () => {
  for (const [name, brush] of Object.entries(BRUSHES)) {
    expect(css).toContain(`.board .cg-shapes [stroke='${brush.color}'] { stroke: var(--mark-${name}); }`);
    expect(css).toContain(`.board .cg-shapes path[fill='${brush.color}'] { fill: var(--mark-${name}); }`);
  }
  expect(new Set(Object.values(BRUSHES).map((b) => b.color)).size).toBe(Object.keys(BRUSHES).length);
});

it('only "system" follows the system', () => {
  expect(resolveTheme('light', true)).toBe('light');
  expect(resolveTheme('dark', false)).toBe('dark');
  expect(resolveTheme('system', true)).toBe('dark');
  expect(resolveTheme('system', false)).toBe('light');
});
