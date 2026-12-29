/**
 * The arrows for the computer's suggestions: one colour, and the rank shown as width and strength. Arrows that would
 * cover each other are moved apart sideways. Lengths are in squares.
 */

export type ArrowMode = 'all' | 'best' | 'none';

export interface Suggestion {
  orig: string;
  dest: string;
}

export interface EngineArrow extends Suggestion {
  /** 0 is the best. */
  rank: number;
  width: number;
  /** How much of the fill's colour shows; the rim around it is always at full strength. */
  opacity: number;
  /** How far the arrow is moved to the side. */
  offset: number;
}

export const RANK_WIDTH = [15 / 64, 10 / 64, 7 / 64] as const;
export const RANK_OPACITY = [1, 0.6, 0.35] as const;
/** The arrow of the line pointed at: this much wider, at full strength; the others keep this share of theirs. */
export const FOCUS_EXTRA = 4 / 64;
export const FOCUS_DIM = 0.4;
/** Between the middle lines of two arrows that would cover each other. */
export const SPREAD = 0.27;

const point = (square: string): [number, number] => [square.charCodeAt(0) - 97, Number(square[1]) - 1];

/** Two arrows that start in the same square, or run along the same line over the same stretch. */
function covers(a: Suggestion, b: Suggestion): boolean {
  if (a.orig === b.orig) return true;
  const [ax, ay] = point(a.orig);
  const [bx, by] = point(a.dest);
  const dx = bx - ax;
  const dy = by - ay;
  const on = (square: string) => {
    const [x, y] = point(square);
    return (x - ax) * dy === (y - ay) * dx ? ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy) : undefined;
  };
  const from = on(b.orig);
  const to = on(b.dest);
  if (from === undefined || to === undefined) return false;
  return Math.min(1, Math.max(from, to)) - Math.max(0, Math.min(from, to)) > 0;
}

/**
 * The arrows to draw for the suggestions, given best first, in the order they are drawn (the best, or the one pointed
 * at, last and so on top). `focus` is the rank of the line pointed at.
 */
export function engineArrows(moves: readonly Suggestion[], mode: ArrowMode, focus?: number): EngineArrow[] {
  if (mode === 'none') return [];
  const ranked = moves
    .slice(0, mode === 'best' ? 1 : RANK_WIDTH.length)
    .map((m, rank) => ({ orig: m.orig, dest: m.dest, rank }))
    // the same move twice: only the better one is drawn
    .filter((m, i, all) => all.findIndex((x) => x.orig === m.orig && x.dest === m.dest) === i);
  const groups: (typeof ranked)[] = [];
  for (const m of ranked) {
    const touching = groups.filter((g) => g.some((x) => covers(x, m)));
    for (const g of touching) groups.splice(groups.indexOf(g), 1);
    groups.push([...touching.flat(), m].sort((a, b) => a.rank - b.rank));
  }
  const focused = focus !== undefined && ranked.some((m) => m.rank === focus);
  const out = groups.flatMap((g) =>
    g.map((m, i): EngineArrow => {
      const mine = focused && m.rank === focus;
      return {
        ...m,
        width: RANK_WIDTH[m.rank]! + (mine ? FOCUS_EXTRA : 0),
        opacity: mine ? 1 : RANK_OPACITY[m.rank]! * (focused ? FOCUS_DIM : 1),
        offset: (i - (g.length - 1) / 2) * SPREAD,
      };
    }),
  );
  const top = (a: EngineArrow) => (focused && a.rank === focus ? -1 : a.rank);
  return out.sort((a, b) => top(b) - top(a));
}

/** Where an arrow runs on the screen, in squares from the top left corner of the board. */
export function arrowEnds(a: EngineArrow, orientation: 'white' | 'black'): { from: [number, number]; to: [number, number] } {
  const screen = (square: string): [number, number] => {
    const [f, r] = point(square);
    return orientation === 'white' ? [f + 0.5, 7.5 - r] : [7.5 - f, r + 0.5];
  };
  const [x1, y1] = screen(a.orig);
  const [x2, y2] = screen(a.dest);
  // sideways is judged on the board, not along the arrow: two arrows on one line that point opposite ways part too
  const [ux, uy] = [x2 - x1, y2 - y1];
  const length = Math.hypot(ux, uy);
  const sign = ux > 0 || (ux === 0 && uy < 0) ? 1 : -1;
  const [nx, ny] = [(-uy / length) * sign, (ux / length) * sign];
  return { from: [x1 + nx * a.offset, y1 + ny * a.offset], to: [x2 + nx * a.offset, y2 + ny * a.offset] };
}

/**
 * The arrows as the inside of one drawing anchored at the a1 square, whose own box is 0..100: one shape, so the order of
 * the arrows is kept.
 */
export function arrowsSvg(arrows: readonly EngineArrow[], orientation: 'white' | 'black'): string {
  const [ax, ay] = orientation === 'white' ? [0, 7] : [7, 0];
  const n = (v: number) => Math.round(v * 100) / 100;
  return arrows
    .map((a) => {
      const { from, to } = arrowEnds(a, orientation);
      const [x1, y1, x2, y2] = [(from[0] - ax) * 100, (from[1] - ay) * 100, (to[0] - ax) * 100, (to[1] - ay) * 100];
      const length = Math.hypot(x2 - x1, y2 - y1);
      const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
      const half = (a.width * 100) / 2;
      const head = a.width * 100 * 1.7;
      const tip = length - (10 / 64) * 100;
      // along the arrow, and to its side
      const at = (along: number, side: number) => `${n(x1 + ux * along - uy * side)},${n(y1 + uy * along + ux * side)}`;
      const d = `M${at(0, half)}L${at(tip - head, half)}L${at(tip - head, half * 2.4)}L${at(tip, 0)}L${at(tip - head, -half * 2.4)}L${at(tip - head, -half)}L${at(0, -half)}Z`;
      return `<path class="engine-arrow" d="${d}" fill-opacity="${n(a.opacity)}" data-rank="${a.rank + 1}" data-move="${a.orig}${a.dest}" data-width="${n(a.width)}" data-mid="${n(from[0])},${n(from[1])} ${n(to[0])},${n(to[1])}"/>`;
    })
    .join('');
}
