/**
 * One opening as database rows and as records.
 *
 * A move is identified by the opening's id and its path from the root (UCI), so the same move made on two devices is
 * the same record. Which move the user has chosen in a position is a record of its own (`choice`), so that the newest
 * choice wins. `is_user_move`, `main`, `trained` and the local numbers (`idx`) are worked out, never sent.
 */
import { positionKey } from '../repertoireChoice';
import { openingOf, recordId } from './record';
import type { Data, Kind, SyncRecord } from './record';

export type Row = Record<string, string | number | null>;

export interface OpeningRows {
  /** user_opening without its local id and uid; `parent_uid` is the global id of the opening it hangs under. */
  opening: Row;
  /** move_node without user_opening_id. */
  nodes: Row[];
  /** review_card without user_opening_id. */
  cards: Row[];
  /** review_log without id and user_opening_id. */
  log: Row[];
  /** learned_line without user_opening_id. */
  lines: Row[];
  /** opening_stop without user_opening_id. */
  stops: Row[];
}

export interface Entry {
  kind: Kind;
  key: string;
  data: Data;
}

export const OPENING_FIELDS = ['name', 'color', 'catalog_opening_id', 'source_kind', 'source_study_id', 'source_chapter_id', 'source_url', 'author', 'start_fen', 'created_at', 'build_opts', 'parent_uid'] as const;
export const CARD_FIELDS = ['due', 'stability', 'difficulty', 'scheduled_days', 'learning_steps', 'reps', 'lapses', 'state', 'last_review', 'fails', 'created_at'] as const;
export const LOG_FIELDS = ['rating', 'state_before', 'due', 'stability', 'difficulty', 'scheduled_days', 'reviewed_at', 'duration_ms', 'wrong_attempts', 'hint_used', 'was_new'] as const;

export const pick = (row: Row, fields: readonly string[]): Data => Object.fromEntries(fields.map((f) => [f, row[f] ?? null]));

/** Castling can be written as the king's two steps or as king takes rook; identities use the latter. */
export function identityUci(uci: string, san: string): string {
  if (!san.startsWith('O-O')) return uci;
  const from = uci.slice(0, 2);
  return `${from}${san.startsWith('O-O-O') ? 'a' : 'h'}${from[1]}`;
}

/** The path of every node, by idx. Parents come before their children. */
export function nodePaths(nodes: readonly Row[]): Map<number, string> {
  const paths = new Map<number, string>();
  const taken = new Set<string>();
  for (const n of [...nodes].sort((a, b) => Number(a.idx) - Number(b.idx))) {
    let path = '';
    if (n.parent_idx !== null) {
      const parent = paths.get(Number(n.parent_idx));
      if (parent === undefined) continue;
      const step = identityUci(String(n.uci), String(n.san));
      path = parent ? `${parent} ${step}` : step;
      // the same move twice in one position (should not happen): both are kept
      for (let i = 2; taken.has(path); i++) path = `${parent ? `${parent} ` : ''}${step}#${i}`;
    }
    taken.add(path);
    paths.set(Number(n.idx), path);
  }
  return paths;
}

export const logKey = (uid: string, path: string, row: Row): string => `${uid}|${path}|${row.reviewed_at}|${row.rating}|${row.duration_ms}`;

/** The records the rows stand for. Moves come in idx order. `born` is not included: only the record knows it. */
export function extractOpening(uid: string, rows: OpeningRows): Map<string, Entry> {
  const out = new Map<string, Entry>();
  const add = (kind: Kind, key: string, data: Data) => out.set(recordId(kind, key), { kind, key, data });
  add('opening', `${uid}|`, pick(rows.opening, OPENING_FIELDS));
  const paths = nodePaths(rows.nodes);
  const userMoves = new Set<number>();
  const chosen = new Map<string, { main: boolean; uci: string }>();
  for (const n of [...rows.nodes].sort((a, b) => Number(a.idx) - Number(b.idx))) {
    const path = paths.get(Number(n.idx));
    if (path === undefined) continue;
    add('node', `${uid}|${path}`, {
      ...pick(n, ['ply', 'san', 'uci', 'fen', 'comment', 'shapes', 'source', 'parked']),
      // elsewhere the position before a move is its parent's position
      ...(path === '' ? { fen_before: n.fen_before ?? null } : {}),
    });
    if (n.is_user_move !== 1 || n.parent_idx === null) continue;
    userMoves.add(Number(n.idx));
    const key = positionKey(String(n.fen_before));
    const seen = chosen.get(key);
    const main = n.main === 1;
    if (!seen || (main && !seen.main)) chosen.set(key, { main, uci: identityUci(String(n.uci), String(n.san)) });
  }
  for (const [key, c] of chosen) add('choice', `${uid}|${key}`, { uci: c.uci });
  for (const c of rows.cards) {
    const path = paths.get(Number(c.node_idx));
    if (path !== undefined && userMoves.has(Number(c.node_idx))) add('card', `${uid}|${path}`, pick(c, CARD_FIELDS));
  }
  for (const l of rows.log) {
    const path = paths.get(Number(l.node_idx));
    if (path !== undefined) add('log', logKey(uid, path, l), pick(l, LOG_FIELDS));
  }
  for (const l of rows.lines) {
    const path = paths.get(Number(l.leaf_idx));
    if (path !== undefined) add('line', `${uid}|${path}`, pick(l, ['learned_at']));
  }
  for (const s of rows.stops) add('stop', `${uid}|${s.pos_key}`, {});
  return out;
}

interface Node {
  path: string;
  rec: SyncRecord;
  /** Newest stamp of a move that is not removed, at or below this one. */
  newest: string;
}

const parentPath = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf(' ')));
const depth = (path: string): number => (path === '' ? 0 : path.split(' ').length);

/**
 * The rows an opening's records give, or null when there is no such opening any more.
 * A removed opening or move comes back when something in or below it is newer than the removal: a removal wins over
 * older changes only. Cards, log and learned lines of a move that is not there are kept as records, without rows.
 */
export function projectOpening(records: readonly SyncRecord[]): OpeningRows | null {
  const opening = records.find((r) => r.kind === 'opening');
  if (!opening?.data) return null;
  const uid = openingOf(opening);
  const rest = (r: SyncRecord) => r.key.slice(uid.length + 1);

  const nodes = new Map<string, Node>();
  for (const r of records) if (r.kind === 'node' && r.data) nodes.set(rest(r), { path: rest(r), rec: r, newest: r.deleted ? '' : r.stamp });
  for (const n of [...nodes.values()].sort((a, b) => depth(b.path) - depth(a.path))) {
    const up = n.path === '' ? undefined : nodes.get(parentPath(n.path));
    if (up && n.newest > up.newest) up.newest = n.newest;
  }
  const root = nodes.get('');
  if (!root || (opening.deleted && root.newest <= opening.stamp)) return null;

  // Parents first, otherwise in the order the moves were first made: the same on every device
  const born = (n: Node) => String(n.rec.data!.born);
  const order: Node[] = [];
  const done = new Map<string, boolean>();
  const place = (n: Node): boolean => {
    const known = done.get(n.path);
    if (known !== undefined) return known;
    const up = n.path === '' ? undefined : nodes.get(parentPath(n.path));
    const present = n.path === '' || (up !== undefined && place(up) && (!n.rec.deleted || n.newest > n.rec.stamp));
    done.set(n.path, present);
    if (present) order.push(n);
    return present;
  };
  place(root);
  for (const n of [...nodes.values()].sort((a, b) => (born(a) < born(b) ? -1 : born(a) > born(b) ? 1 : a.path < b.path ? -1 : 1))) place(n);

  const color = opening.data.color === 'white' ? 'w' : 'b';
  const idx = new Map(order.map((n, i) => [n.path, i]));
  const rows: Row[] = order.map((n, i) => {
    const d = n.rec.data!;
    const fenBefore = n.path === '' ? d.fen_before! : nodes.get(parentPath(n.path))!.rec.data!.fen!;
    return {
      idx: i,
      parent_idx: n.path === '' ? null : idx.get(parentPath(n.path))!,
      ply: d.ply!,
      san: d.san!,
      uci: d.uci!,
      fen_before: fenBefore,
      fen: d.fen!,
      comment: d.comment!,
      shapes: d.shapes!,
      is_user_move: i > 0 && String(fenBefore).split(' ')[1] === color ? 1 : 0,
      source: d.source!,
      main: 1,
      trained: 0,
      decided: 1,
      parked: d.parked!,
    };
  });

  // one chosen move per position
  const live = (kind: Kind) => records.filter((r) => r.kind === kind && !r.deleted && r.data);
  const choices = new Map(live('choice').map((r) => [rest(r), String(r.data!.uci)]));
  const positions = new Map<string, Row[]>();
  for (const n of rows) {
    if (n.is_user_move !== 1) continue;
    const key = positionKey(String(n.fen_before));
    positions.set(key, [...(positions.get(key) ?? []), n]);
  }
  for (const [key, moves] of positions) {
    const ids = moves.map((m) => identityUci(String(m.uci), String(m.san)));
    let want = choices.get(key);
    // the chosen move is gone: the first one that is not set aside takes its place
    if (want === undefined || !ids.includes(want)) want = ids[Math.max(0, moves.findIndex((m) => m.parked !== 1))];
    moves.forEach((m, i) => (m.main = ids[i] === want ? 1 : 0));
  }
  for (const n of rows) {
    const up = n.parent_idx === null ? undefined : rows[Number(n.parent_idx)]!;
    n.trained = !up || (up.trained === 1 && n.parked !== 1 && !(n.is_user_move === 1 && n.main === 0)) ? 1 : 0;
  }

  const at = (path: string) => idx.get(path);
  const byKey = (a: SyncRecord, b: SyncRecord) => (a.key < b.key ? -1 : 1);
  return {
    opening: pick(opening.data, OPENING_FIELDS),
    nodes: rows,
    cards: live('card').flatMap((r) => {
      const i = at(rest(r));
      return i !== undefined && rows[i]!.is_user_move === 1 ? [{ node_idx: i, ...r.data }] : [];
    }),
    log: live('log')
      .sort((a, b) => Number(a.data!.reviewed_at) - Number(b.data!.reviewed_at) || byKey(a, b))
      .flatMap((r) => {
        const i = at(rest(r).split('|', 1)[0]!);
        return i === undefined ? [] : [{ node_idx: i, ...r.data }];
      }),
    lines: live('line').flatMap((r) => {
      const i = at(rest(r));
      return i === undefined ? [] : [{ leaf_idx: i, ...r.data }];
    }),
    stops: live('stop').map((r) => ({ pos_key: rest(r) })),
  };
}
