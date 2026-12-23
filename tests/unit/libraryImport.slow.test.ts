import { beforeEach, describe, expect, it } from 'vitest';
import { importPgnFile } from '../../src/core/libraryImport';
import { Repos } from '../../src/data/repositories';
import { bigFile } from './bigPgn';
import { memoryDb } from './nodeDriver';

const NOW = 1_700_000_000_000;
let repos: Repos;
beforeEach(async () => {
  repos = new Repos(await memoryDb());
});

const noYield = async () => undefined;

describe('reading a file in parts', () => {
  it('a stream of 20,000 short games is imported without the whole text ever being in one string', async () => {
    const n = 20_000;
    let produced = 0;
    let longest = 0;
    async function* stream() {
      for (let i = 0; i < n; i += 50) {
        const chunk = bigFile(50).replace(/E\d+/g, () => `E${produced++}`);
        longest = Math.max(longest, chunk.length);
        yield chunk;
      }
    }
    let progress = 0;
    const report = await importPgnFile(repos.library, 'Stream', stream(), { now: () => NOW, yieldFn: noYield, onProgress: (p) => (progress = p.done) });
    expect(report.imported).toBe(n);
    expect(report.skipped).toBe(0);
    expect(progress).toBe(n);
    expect(longest).toBeLessThan(50_000); // each part is a small slice; the full text would be about 100x that
    expect((await repos.library.imports())[0]!.games).toBe(n);
  }, 120_000);
});
