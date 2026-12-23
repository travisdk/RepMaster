import { afterAll, describe, expect, it } from 'vitest';
import { UciEngine, playLine, playUci, scoreValue } from '../../src/core/engine';
import { LEVELS, levelParams, pickMove, searchOptions } from '../../src/core/strength';
import { realStockfishTransport } from './engineHelpers';

describe('the real Stockfish (WebAssembly)', () => {
  const engine = new UciEngine(realStockfishTransport());
  afterAll(() => engine.dispose());

  it('finds a mate in one with a back-rank rook', async () => {
    const a = await engine.analyse('6k1/5ppp/8/8/8/8/5PPP/RR4K1 w - - 0 1', { depth: 8 });
    expect(a.lines[0]!.score.mate).toBe(1);
    expect(['a1a8', 'b1b8']).toContain(a.lines[0]!.move);
  }, 30_000);

  it("finds Scholar's mate (Qxf7#) in a known position", async () => {
    const a = await engine.analyse('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', { depth: 8 });
    expect(a.lines[0]!.move).toBe('h5f7');
    expect(a.lines[0]!.score.mate).toBe(1);
  }, 30_000);

  it('evaluates the start position as roughly equal and returns a variation', async () => {
    const a = await engine.analyse('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { depth: 10, multipv: 3 });
    expect(a.lines).toHaveLength(3);
    expect(Math.abs(a.lines[0]!.score.cp ?? 9999)).toBeLessThan(120);
    expect(a.lines[0]!.pv.length).toBeGreaterThanOrEqual(3);
    expect(playLine('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', a.lines[0]!.pv).sans.length).toBe(a.lines[0]!.pv.length);
  }, 30_000);

  it('can evaluate one given move, and sees that a blunder is much worse than a good move', async () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const good = await engine.analyse(fen, { depth: 10, searchMoves: ['g1f3'] });
    const bad = await engine.analyse(fen, { depth: 10, searchMoves: ['f2f3'] });
    expect(good.lines[0]!.move).toBe('g1f3');
    expect(bad.lines[0]!.move).toBe('f2f3');
    expect(scoreValue(good.lines[0]!.score) - scoreValue(bad.lines[0]!.score)).toBeGreaterThan(60);
  }, 30_000);
});

describe('the real Stockfish at chosen levels', () => {
  const real = realStockfishTransport();
  const sent: string[] = [];
  const heard: string[] = [];
  const spy = {
    send: (c: string) => (sent.push(c), real.send(c)),
    onLine: (h: (l: string) => void) => real.onLine((l) => (heard.push(l), h(l))),
    close: () => real.close(),
  };
  const engine = new UciEngine(spy);
  afterAll(() => engine.dispose());
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  it('accepts the limiter and the skill level, and still answers with a legal move at every level of the table', async () => {
    for (const lv of LEVELS) {
      const a = await engine.analyse(start, searchOptions(lv));
      expect(a.lines.length, `level ${lv.elo}`).toBeGreaterThan(0);
      expect(playUci(start, a.lines[0]!.move), `level ${lv.elo}`).toBeDefined();
      if (lv.multipv > 1) expect(a.lines.length, `level ${lv.elo}`).toBeGreaterThanOrEqual(Math.min(lv.multipv, 4));
    }
    // the parameters were really sent, and the engine knew every option
    expect(sent).toContain('setoption name UCI_LimitStrength value true');
    expect(sent).toContain('setoption name UCI_Elo value 1400');
    expect(sent).toContain('setoption name UCI_Elo value 2500');
    expect(sent).toContain('setoption name Skill Level value 0');
    expect(sent.some((c) => /^go depth 1 nodes 200\b/.test(c))).toBe(true);
    expect(heard.filter((l) => /no such option/i.test(l))).toEqual([]);
  }, 120_000);

  it('picks a mate in one at the lowest level, and plays at full strength again after a weak search', async () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/RR4K1 w - - 0 1';
    const weak = await engine.analyse(fen, searchOptions(levelParams(400)));
    expect(pickMove(weak.lines, levelParams(400), () => 0.5)!.move).toMatch(/^(a1a8|b1b8)$/);
    const full = await engine.analyse(fen, { depth: 8 });
    expect(full.lines[0]!.score.mate).toBe(1);
  }, 60_000);
});
