/** Random changes on two and three devices, synced in random order: they all end with exactly the same data. */
import { makeUci } from 'chessops/util';
import { describe, expect, it } from 'vitest';
import { newCardState, reviewCard } from '../../src/core/srs';
import type { Color } from '../../src/core/types';
import { chessAt, contents, createOpening, moveNode, records, send, T0, world } from './syncHelpers';
import type { Device } from './syncHelpers';

/** Small fixed-seed generator (mulberry32). */
function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { int, of: <T>(list: readonly T[]): T => list[int(list.length)]! };
}
type Random = ReturnType<typeof random>;

/** A few moves only, so that devices often meet in the same positions and lines. */
function someMoves(fen: string): string[] {
  const pos = chessAt(fen);
  const out: string[] = [];
  for (const [from, tos] of pos.allDests()) for (const to of tos) out.push(makeUci({ from, to }));
  return out.filter((u) => !/[18]$/.test(u)).slice(0, 3);
}

async function change(d: Device, r: Random, now: number): Promise<void> {
  const { repos } = d;
  const openings = await repos.openings.list();
  if (openings.length === 0 || r.int(14) === 0) {
    await createOpening(d, `o${r.int(1000)}`, r.of<Color>(['white', 'black']), [r.of(['e2e4 e7e5', 'd2d4 d7d5', 'e2e4 c7c5'])], now);
    return;
  }
  const row = r.of(openings);
  const tree = (await repos.openings.getTree(row.id, row.color))!;
  const node = r.of(tree.nodes);
  const own = tree.nodes.filter((n) => n.isUserMove && n.parent !== null);
  const move = own.length ? r.of(own) : undefined;
  switch (r.int(18)) {
    case 0:
    case 1:
    case 2: {
      const uci = r.of(someMoves(node.fen));
      if (uci && !node.children.some((c) => tree.nodes[c]!.uci === uci)) await repos.openings.appendNodes(row.id, [moveNode(tree.nodes.length, node, uci, row.color)]);
      return;
    }
    case 3:
      if (node.id) await repos.openings.deleteBranch(row.id, node.id);
      return;
    case 4:
      if (node.id) await repos.openings.setParked(row.id, node.id, !node.parked);
      return;
    case 5:
      if (move) await repos.openings.setChosen(row.id, own.filter((n) => n.fenBefore === move.fenBefore).map((n) => ({ idx: n.id, main: n.uci === move.uci })));
      return;
    case 6:
    case 7: {
      if (!move) return;
      await repos.cards.ensureCards(row.id, [move.id], now);
      if (!move.trained) return;
      const grade = r.of(['again', 'good', 'easy'] as const);
      const before = newCardState(now);
      const { card, log } = reviewCard(before, grade, now, 0.9);
      await repos.cards.saveReview({ openingId: row.id, nodeId: move.id, rating: grade, before, after: card, log, fails: r.int(3), durationMs: r.int(5000), wrongAttempts: 0, hintUsed: false, wasNew: r.int(2) === 0 });
      return;
    }
    case 8:
      await repos.openings.markLineLearned(row.id, node.id, now);
      return;
    case 9:
      if (r.int(2)) await repos.extend.addStop(row.id, `s${r.int(3)}`);
      else await repos.extend.removeStop(row.id, `s${r.int(3)}`);
      return;
    case 10:
      await repos.openings.rename(row.id, `n${r.int(1000)}`);
      return;
    case 11:
      if (r.int(3) === 0) await repos.openings.remove(row.id);
      else await repos.openings.switchColor(row.id, row.color === 'white' ? 'black' : 'white');
      return;
    case 12:
      await repos.settings.set(r.of(['newPerDay', 'tacticsPerDay'] as const), r.int(20));
      return;
    case 13: {
      const list = await repos.analyses.list();
      if (list.length && r.int(2)) await repos.analyses.remove(r.of(list).id);
      else await repos.analyses.save(`a${r.int(100)}`, '*', now, list.length ? r.of(list).id : undefined);
      return;
    }
    case 14: {
      const list = await repos.games.list();
      if (list.length && r.int(3) === 0) await repos.games.remove(r.of(list).id);
      else await repos.games.save({ id: list.length && r.int(2) ? r.of(list).id : undefined, playedAt: now, level: r.int(8), color: 'white', result: '*', reason: '', opening: '', hints: 0, pgn: '*' }, now);
      return;
    }
    case 15: {
      const id = `g${r.int(3)}`;
      if (r.int(2)) await repos.starredMasters.unstar(id);
      else await repos.starredMasters.star({ id, pgn: `${r.int(9)}`, white: 'w', black: 'b', result: '*' }, now);
      return;
    }
    default: {
      const id = `p${r.int(4)}`;
      if ((await repos.puzzles.due(now + 1e10)).some((p) => p.puzzle.id === id)) await repos.puzzles.recordReview(id, r.int(2) === 0, now, 0.9);
      else await repos.puzzles.recordNew({ id, fen: 'f', moves: ['e2e4'], rating: 1500, gameUrl: 'https://lichess.org/x', opening: ['A'] }, 'white', r.int(2) === 0, now, 0.9);
    }
  }
}

/** A full round in both directions between every pair, until it reaches everyone. */
async function syncAll(devices: Device[], r: Random): Promise<void> {
  const pairs = devices.flatMap((a) => devices.filter((b) => b !== a).map((b) => [a, b] as const));
  for (let round = 0; round < 2; round++) {
    const left = [...pairs];
    while (left.length) {
      const [from, to] = left.splice(r.int(left.length), 1)[0]!;
      await send(from, to);
    }
  }
}

async function run(seed: number, count: number, steps: number) {
  const r = random(seed);
  const w = world();
  const devices: Device[] = [];
  for (let i = 0; i < count; i++) devices.push(await w.device([0, 3_600_000, -3_600_000][i]!));
  const seen = new Map<string, number>();
  for (let step = 0; step < steps; step++) {
    await change(r.of(devices), r, T0 + step * 1000);
    if (r.int(8) !== 0) continue;
    // a sync in the middle: one direction, everything or only what is new, sometimes twice
    const from = r.int(count);
    const to = (from + 1 + r.int(count - 1)) % count;
    const key = `${from}>${to}`;
    const since = r.int(2) ? (seen.get(key) ?? 0) : 0;
    seen.set(key, await send(devices[from]!, devices[to]!, since));
    if (r.int(4) === 0) await send(devices[from]!, devices[to]!, since);
    expect(await devices[to]!.repos.sync.reconcile(), `seed ${seed}, step ${step}`).toBe(0);
  }
  await syncAll(devices, r);
  return devices;
}

describe('convergence', () => {
  for (const [seed, count] of [[1, 2], [2, 2], [3, 3], [4, 3], [5, 2], [6, 3]] as const) {
    it(`${count} devices agree, seed ${seed}`, async () => {
      const devices = await run(seed, count, 90);
      const [first, ...others] = devices;
      for (const d of others) {
        expect(await records(d)).toEqual(await records(first!));
        expect(await contents(d)).toBe(await contents(first!));
      }
      // syncing again changes nothing, and nothing was left unstamped
      const before = await contents(first!);
      for (const d of others) {
        expect(await first!.repos.sync.merge(JSON.stringify(await d.repos.sync.fullPack()))).toBe(0);
        expect(await d.repos.sync.reconcile()).toBe(0);
      }
      expect(await contents(first!)).toBe(before);
    });
  }

  it('the order packs arrive in does not matter', async () => {
    const devices = await run(7, 3, 90);
    const packs = [];
    for (const d of devices) {
      await change(d, random(11), T0 + 500_000);
      packs.push(JSON.stringify(await d.repos.sync.fullPack()));
    }
    const results = [];
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0, 1]]) {
      const fresh = await world().device();
      for (const i of order) await fresh.repos.sync.merge(packs[i]!);
      results.push([await records(fresh), await contents(fresh)]);
    }
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });
});
