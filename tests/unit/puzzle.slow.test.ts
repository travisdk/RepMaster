import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PuzzleRun } from '../../src/core/puzzle';
import { familySlug, unpackPuzzles } from '../../src/core/puzzleData';
import type { PuzzleFile } from '../../src/core/puzzleData';

describe('the generated puzzle files', () => {
  const dir = join(__dirname, '../../src/data/puzzles');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith('fam-')) : [];
  it('is small enough, filed by family, and every solution is playable', () => {
    expect(files.length).toBeGreaterThan(20);
    let bytes = 0;
    let total = 0;
    for (const f of files) {
      const raw = readFileSync(join(dir, f), 'utf8');
      bytes += raw.length;
      const file = JSON.parse(raw) as PuzzleFile;
      expect(f).toBe(`fam-${familySlug(file.family)}.json`);
      expect(file.puzzles.length).toBeLessThanOrEqual(300);
      const perGroup = new Map<number, number>();
      for (const p of file.puzzles) perGroup.set(p[5], (perGroup.get(p[5]) ?? 0) + 1);
      for (const c of perGroup.values()) expect(c).toBeLessThanOrEqual(60);
      for (const g of file.groups) expect(g[0]).toBe(file.family);
      // every puzzle: the whole solution can be played through, ending solved
      unpackPuzzles(file).forEach((p) => {
        total++;
        const run = new PuzzleRun(p);
        run.start();
        let last = '';
        for (let k = 1; k < p.moves.length && !run.finished; k += 2) last = run.answer(p.moves[k]!).kind;
        expect(last, p.id).toBe('solved');
        expect(run.failed).toBe(false);
      });
    }
    expect(bytes).toBeLessThan(8 * 1024 * 1024);
    expect(total).toBeGreaterThan(5000);
  });
});
