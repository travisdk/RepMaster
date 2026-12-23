import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCENTS, BOARD_COLORS, resolveTheme } from '../../src/core/appearance';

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

it('only "system" follows the system', () => {
  expect(resolveTheme('light', true)).toBe('light');
  expect(resolveTheme('dark', false)).toBe('dark');
  expect(resolveTheme('system', true)).toBe('dark');
  expect(resolveTheme('system', false)).toBe('light');
});
