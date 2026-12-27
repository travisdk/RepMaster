import { Chess } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';
import type { Color, MoveNodeData, OpeningTree } from '../../src/core/types';
import { Repos } from '../../src/data/repositories';
import { memoryDb } from './nodeDriver';

export const T0 = Date.parse('2026-03-10T10:00:00Z');
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** A simulated device: its own database and its own (possibly wrong) clock. */
export interface Device {
  repos: Repos;
  /** Milliseconds this device's clock is off by. */
  skew: number;
}

/** Shared time of a test: every reading is a millisecond later than the one before. */
export function world() {
  let time = T0;
  const tick = () => ++time;
  return {
    tick,
    async device(skew = 0): Promise<Device> {
      const d = { skew } as Device;
      d.repos = new Repos(await memoryDb(), () => tick() + d.skew);
      return d;
    },
  };
}

export const chessAt = (fen: string) => Chess.fromSetup(parseFen(fen).unwrap()).unwrap();

export function moveNode(id: number, parent: MoveNodeData, uci: string, color: Color): MoveNodeData {
  const pos = chessAt(parent.fen);
  const move = parseUci(uci)!;
  const san = makeSan(pos, move);
  pos.play(move);
  return {
    id,
    parent: parent.id,
    ply: parent.ply + 1,
    san,
    uci: makeUci(move),
    fenBefore: parent.fen,
    fen: makeFen(pos.toSetup()),
    comment: '',
    shapes: [],
    isUserMove: parent.fen.split(' ')[1] === color[0],
    children: [],
  };
}

export const rootNode = (): MoveNodeData => ({ id: 0, parent: null, ply: 0, san: '', uci: '', fenBefore: START, fen: START, comment: '', shapes: [], isUserMove: false, children: [] });

/** A tree of the given lines, each written as UCI moves separated by spaces. */
export function treeOf(color: Color, lines: string[]): OpeningTree {
  const nodes = [rootNode()];
  for (const line of lines) {
    let at = nodes[0]!;
    for (const uci of line.split(' ')) {
      let next = at.children.map((c) => nodes[c]!).find((n) => n.uci === uci);
      if (!next) {
        next = moveNode(nodes.length, at, uci, color);
        nodes.push(next);
        at.children.push(next.id);
      }
      at = next;
    }
  }
  return { color, startFen: START, nodes };
}

export const createOpening = (d: Device, name: string, color: Color, lines: string[], now = T0) =>
  d.repos.openings.create({ name, color, sourceKind: 'pgn' }, treeOf(color, lines), now);

/** Send what `from` has to `to`: everything, or what changed since `since`. Returns the pack's `upTo`. */
export async function send(from: Device, to: Device, since = 0): Promise<number> {
  const pack = await from.repos.sync.changesSince(since);
  await to.repos.sync.merge(JSON.stringify(pack));
  return pack.upTo;
}

export async function syncBoth(a: Device, b: Device): Promise<void> {
  await send(a, b);
  await send(b, a);
}

/** The records of a device, without its own change numbers: equal on devices that agree. */
export async function records(d: Device): Promise<string[]> {
  const rows = await d.repos.db.select(`SELECT kind, key, stamp, deleted, epoch, review, data FROM sync_record ORDER BY kind, key`);
  return rows.map((r) => JSON.stringify(r));
}

/** Everything synchronised as the tables hold it, without any local number. */
export async function contents(d: Device): Promise<string> {
  const { db } = d.repos;
  const openings = [];
  for (const o of await db.select<Record<string, unknown> & { id: number }>(`SELECT * FROM user_opening ORDER BY uid`)) {
    const nodes = await db.select<Record<string, unknown> & { idx: number; parent_idx: number | null; uci: string }>(`SELECT * FROM move_node WHERE user_opening_id = ? ORDER BY idx`, [o.id]);
    const path: string[] = [];
    for (const n of nodes) path[n.idx] = n.parent_idx === null ? '' : `${path[n.parent_idx]} ${n.uci}`.trim();
    const of = async (table: string, column: string) =>
      (await db.select<Record<string, unknown>>(`SELECT * FROM ${table} WHERE user_opening_id = ?`, [o.id]))
        .map(({ id: _id, user_opening_id: _o, [column]: at, ...rest }) => JSON.stringify({ at: column ? path[at as number] : undefined, ...rest }))
        .sort();
    const { id: _id, ...opening } = o;
    openings.push({
      opening,
      nodes: nodes.map(({ user_opening_id: _o, idx, parent_idx: _p, ...rest }) => ({ path: path[idx], ...rest })),
      cards: await of('review_card', 'node_idx'),
      log: await of('review_log', 'node_idx'),
      lines: await of('learned_line', 'leaf_idx'),
      stops: await of('opening_stop', ''),
    });
  }
  const flat: Record<string, string[]> = {};
  for (const table of ['puzzle_card', 'puzzle_solved', 'puzzle_log', 'saved_analysis', 'played_game', 'starred_master_game', 'settings']) {
    const key = table === 'saved_analysis' || table === 'played_game' || table === 'puzzle_log' ? 'id' : '';
    flat[table] = (await db.select<Record<string, unknown>>(`SELECT * FROM ${table}`))
      .map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => k !== key))))
      .sort();
  }
  return JSON.stringify({ openings, flat }, null, 1);
}

export async function idOf(d: Device, name: string): Promise<number> {
  return (await d.repos.openings.list()).find((o) => o.name === name)!.id;
}

/** The node reached by these moves. */
export async function nodeAt(d: Device, openingId: number, line: string) {
  const row = (await d.repos.openings.get(openingId))!;
  const tree = (await d.repos.openings.getTree(openingId, row.color))!;
  let at = tree.nodes[0]!;
  for (const uci of line.split(' ').filter(Boolean)) {
    const next = at.children.map((c) => tree.nodes[c]!).find((n) => n.uci === uci);
    if (!next) return undefined;
    at = next;
  }
  return at;
}
