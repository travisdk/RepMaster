/** A large repertoire: a full pack is made and merged within about two seconds. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { MoveNodeData } from '../../src/core/types';
import type { Device } from './syncHelpers';
import { chessAt, moveNode, rootNode, T0, world } from './syncHelpers';
import { makeUci } from 'chessops/util';

/** A tree of `size` moves, filled breadth first with up to three moves in each position. */
function bigTree(size: number) {
  const nodes: MoveNodeData[] = [rootNode()];
  for (let at = 0; nodes.length <= size; at++) {
    const parent = nodes[at]!;
    let taken = 0;
    for (const [from, tos] of chessAt(parent.fen).allDests()) {
      for (const to of tos) {
        if (taken === 3 || nodes.length > size || to < 8 || to >= 56) continue;
        const node = moveNode(nodes.length, parent, makeUci({ from, to }), 'white');
        nodes.push(node);
        parent.children.push(node.id);
        taken++;
      }
    }
  }
  return { color: 'white' as const, startFen: nodes[0]!.fen, nodes };
}

describe('a large pack', () => {
  let a: Device;
  let b: Device;

  // the test data has a time limit of its own, so that the test times what it is about
  beforeAll(async () => {
    const w = world();
    a = await w.device();
    b = await w.device();
    const tree = bigTree(5000);
    const id = await a.repos.openings.create({ name: 'Big', color: 'white', sourceKind: 'pgn' }, tree, T0);
    const own = tree.nodes.filter((n) => n.isUserMove).map((n) => n.id);
    await a.repos.db.execute(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 19999)
       INSERT INTO review_log (user_opening_id, node_idx, rating, state_before, due, stability, difficulty, scheduled_days, reviewed_at, duration_ms, wrong_attempts, hint_used, was_new)
       SELECT ?, (SELECT value FROM json_each(?) WHERE key = i % ?), 'good', 2, ? + i, 3.5, 5.5, 4, ? + i, 900, 0, 0, 0 FROM n`,
      [id, JSON.stringify(own), own.length, T0, T0],
    );
    await a.repos.sync.reconcile(); // stamps the log rows written directly above
  });

  it('of 5,000 moves and 20,000 log entries is made and merged within 2 seconds', async () => {
    const started = performance.now();
    const text = JSON.stringify(await a.repos.sync.fullPack());
    const made = performance.now();
    await b.repos.sync.merge(text);
    const merged = performance.now();
    console.log(`pack made in ${Math.round(made - started)} ms (${(text.length / 1e6).toFixed(1)} MB), merged in ${Math.round(merged - made)} ms`);

    const count = async (table: string) => (await b.repos.db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n;
    expect(await count('move_node')).toBe(5001);
    expect(await count('review_log')).toBe(20000);
    expect(merged - started).toBeLessThan(2000);
  });
});
