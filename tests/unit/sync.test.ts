import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { writeBackup } from '../../src/data/backup';
import { Repos } from '../../src/data/repositories';
import { closeFileDbs, memoryDb } from './nodeDriver';
import { Clock, stampOf } from '../../src/core/sync/clock';
import { PACK_VERSION, parsePack, SyncPackError } from '../../src/core/sync/pack';
import { compareRecords, SYNCED_SETTINGS } from '../../src/core/sync/record';
import type { SyncRecord } from '../../src/core/sync/record';
import type { ReviewRecord } from '../../src/core/drill';
import { newCardState, reviewCard } from '../../src/core/srs';
import { DEFAULT_SETTINGS } from '../../src/data/repositories';
import { contents, createOpening, idOf, moveNode, nodeAt, records, send, syncBoth, T0, world } from './syncHelpers';
import type { Device } from './syncHelpers';

const LINES = ['e2e4 e7e5 g1f3 b8c6 f1c4', 'e2e4 c7c5 g1f3 d7d6 d2d4'];
const HOUR = 3_600_000;

/** Two devices that both have the opening "A". */
async function pair(skewB = 0) {
  const w = world();
  const a = await w.device();
  const b = await w.device(skewB);
  await createOpening(a, 'A', 'white', LINES);
  await syncBoth(a, b);
  return { w, a, b, ia: await idOf(a, 'A'), ib: await idOf(b, 'A') };
}

async function review(d: Device, opening: number, line: string, grade: 'again' | 'good', at: number): Promise<void> {
  const node = (await nodeAt(d, opening, line))!;
  await d.repos.cards.ensureCards(opening, [node.id], at);
  const before = newCardState(at);
  const { card, log } = reviewCard(before, grade, at, 0.9);
  const rec: ReviewRecord = { openingId: opening, nodeId: node.id, rating: grade, before, after: card, log, fails: grade === 'again' ? 1 : 0, durationMs: 900, wrongAttempts: 0, hintUsed: false, wasNew: true };
  await d.repos.cards.saveReview(rec);
}

const cardAt = async (d: Device, opening: number, line: string) => {
  const node = await nodeAt(d, opening, line);
  return node && (await d.repos.db.select<{ last_review: number | null; reps: number }>(`SELECT * FROM review_card WHERE user_opening_id = ? AND node_idx = ?`, [opening, node.id]))[0];
};
const logCount = async (d: Device) => (await d.repos.db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM review_log`))[0]!.n;

async function agree(...devices: Device[]) {
  for (const d of devices.slice(1)) {
    expect(await records(d)).toEqual(await records(devices[0]!));
    expect(await contents(d)).toBe(await contents(devices[0]!));
  }
  // nothing is left unstamped: the tables are what the records give
  for (const d of devices) expect(await d.repos.sync.reconcile()).toBe(0);
}

describe('clock and order', () => {
  it('never goes back and passes every stamp it has seen', () => {
    const c = new Clock('a', '');
    const first = c.next(1000);
    expect(c.next(500) > first).toBe(true);
    c.see(stampOf(9_000_000, 3, 'b'));
    expect(c.next(1000) > stampOf(9_000_000, 3, 'b')).toBe(true);
  });

  it('orders records in one total order (every pair and triple agrees)', () => {
    const all: SyncRecord[] = [];
    const stamps = ['', stampOf(1, 0, 'a'), stampOf(2, 0, 'a'), stampOf(3, 0, 'b')];
    for (const stamp of stamps.slice(1))
      for (const epoch of stamps)
        for (const review of stamps)
          for (const deleted of [false, true]) all.push({ kind: 'card', key: 'u|p', stamp, deleted, epoch: deleted ? stamp : epoch, review: deleted ? '' : review, data: null });
    all.sort(compareRecords);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(compareRecords(all[i]!, all[j]!)).toBeLessThanOrEqual(0);
  });
});

describe('merging', () => {
  it('copies an opening with its cards, log, learned lines, stops and flat data', async () => {
    const w = world();
    const a = await w.device();
    const b = await w.device();
    const id = await createOpening(a, 'A', 'white', LINES);
    await review(a, id, 'e2e4', 'good', T0);
    await a.repos.openings.markLineLearned(id, (await nodeAt(a, id, LINES[0]!))!.id, T0);
    await a.repos.extend.addStop(id, 'k w KQkq -');
    await a.repos.analyses.save('Mine', '1. e4 *', T0);
    await a.repos.games.add({ playedAt: T0, level: 3, color: 'white', result: '1-0', reason: 'mate', opening: '', hints: 0, pgn: '*', ucis: ['e2e4'] });
    await a.repos.starredMasters.star({ id: 'abc', pgn: '*', white: 'W', black: 'B', result: '1-0' }, T0);
    await a.repos.puzzles.recordNew({ id: 'p1', fen: 'f', moves: ['e2e4'], rating: 1500, gameUrl: 'https://lichess.org/x', opening: ['A'] }, 'white', false, T0, 0.9);
    await a.repos.puzzles.recordNew({ id: 'p2', fen: 'f', moves: ['e2e4'], rating: 1500, gameUrl: 'https://lichess.org/y', opening: ['A'] }, 'white', true, T0, 0.9);
    await a.repos.settings.set('newPerDay', 4);
    await send(a, b);
    await agree(a, b);
    expect((await b.repos.settings.load()).newPerDay).toBe(4);
    expect((await b.repos.puzzles.counts())).toEqual({ solved: 1, cards: 1 });
  });

  it('keeps two openings made independently, even with the same name', async () => {
    const w = world();
    const a = await w.device();
    const b = await w.device();
    await createOpening(a, 'Italian', 'white', LINES);
    await createOpening(b, 'Italian', 'white', LINES);
    await syncBoth(a, b);
    await agree(a, b);
    expect(await b.repos.openings.list()).toHaveLength(2);
  });

  it('keeps moves added on both sides', async () => {
    const { a, b, ia, ib } = await pair();
    for (const [d, id, uci] of [[a, ia, 'c7c6'], [b, ib, 'e7e6']] as const) {
      const at = (await nodeAt(d, id, 'e2e4'))!;
      const size = (await d.repos.openings.getTree(id, 'white'))!.nodes.length;
      await d.repos.openings.appendNodes(id, [moveNode(size, at, uci, 'white')]);
    }
    await syncBoth(a, b);
    await agree(a, b);
    expect(await nodeAt(a, ia, 'e2e4 e7e6')).toBeDefined();
    expect(await nodeAt(b, ib, 'e2e4 c7c6')).toBeDefined();
  });

  it('the newest choice wins in a position and the other move is set aside, not deleted', async () => {
    const { a, b, ia, ib } = await pair();
    for (const [d, id, uci] of [[a, ia, 'd2d4'], [b, ib, 'b1c3']] as const) {
      const at = (await nodeAt(d, id, 'e2e4 e7e5'))!;
      const size = (await d.repos.openings.getTree(id, 'white'))!.nodes.length;
      const added = moveNode(size, at, uci, 'white');
      await d.repos.openings.appendNodes(id, [added]);
      const knight = (await nodeAt(d, id, 'e2e4 e7e5 g1f3'))!;
      await d.repos.openings.setChosen(id, [{ idx: knight.id, main: false }, { idx: added.id, main: true }]);
    }
    await syncBoth(a, b); // b chose last
    await agree(a, b);
    for (const [d, id] of [[a, ia], [b, ib]] as const) {
      expect((await nodeAt(d, id, 'e2e4 e7e5 b1c3'))!.main).toBe(true);
      expect((await nodeAt(d, id, 'e2e4 e7e5 d2d4'))!.main).toBe(false);
      expect((await nodeAt(d, id, 'e2e4 e7e5 g1f3'))!.main).toBe(false);
      expect((await nodeAt(d, id, 'e2e4 e7e5 g1f3 b8c6'))!.trained).toBe(false);
    }
  });

  it('a card takes the state of the latest review, and the log holds both once', async () => {
    const { a, b, ia, ib } = await pair();
    await review(a, ia, 'e2e4', 'again', T0 + 1000);
    await review(b, ib, 'e2e4', 'good', T0 + 5000); // the later review
    // a card only created, and created last, does not overwrite a reviewed one
    await review(b, ib, 'e2e4 c7c5 g1f3', 'good', T0 + 6000);
    await a.repos.cards.ensureCards(ia, [(await nodeAt(a, ia, 'e2e4 c7c5 g1f3'))!.id], T0 + 7000);
    await syncBoth(a, b);
    await syncBoth(a, b);
    await agree(a, b);
    expect((await cardAt(a, ia, 'e2e4'))!.last_review).toBe(T0 + 5000);
    expect((await cardAt(a, ia, 'e2e4 c7c5 g1f3'))!.reps).toBeGreaterThan(0);
    expect(await logCount(a)).toBe(3);
  });

  it('a branch deleted on one device goes on the other, also when it was trained there afterwards', async () => {
    const { a, b, ia, ib } = await pair();
    await review(a, ia, 'e2e4 c7c5 g1f3', 'good', T0);
    await syncBoth(a, b);
    await a.repos.openings.deleteBranch(ia, (await nodeAt(a, ia, 'e2e4 c7c5'))!.id);
    await review(b, ib, 'e2e4 c7c5 g1f3', 'good', T0 + 9000); // training does not change the moves
    await syncBoth(a, b);
    await agree(a, b);
    for (const [d, id] of [[a, ia], [b, ib]] as const) expect(await nodeAt(d, id, 'e2e4 c7c5')).toBeUndefined();
    expect((await b.repos.db.select(`SELECT * FROM review_card`)).length).toBe(0);
  });

  it('a move added later under a branch that was deleted elsewhere brings its path back', async () => {
    const { a, b, ia, ib } = await pair();
    await a.repos.openings.deleteBranch(ia, (await nodeAt(a, ia, 'e2e4 c7c5'))!.id);
    const at = (await nodeAt(b, ib, 'e2e4 c7c5 g1f3 d7d6 d2d4'))!;
    const size = (await b.repos.openings.getTree(ib, 'white'))!.nodes.length;
    await b.repos.openings.appendNodes(ib, [moveNode(size, at, 'c5d4', 'white')]);
    await syncBoth(a, b);
    await agree(a, b);
    expect(await nodeAt(a, ia, 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4')).toBeDefined();
  });

  it('a removed opening goes; a newer change elsewhere brings it back whole', async () => {
    const { a, b, ia } = await pair();
    await a.repos.openings.remove(ia);
    await syncBoth(a, b);
    expect(await b.repos.openings.list()).toHaveLength(0);
    await agree(a, b);

    const other = await pair();
    await other.a.repos.openings.remove(other.ia);
    await other.b.repos.openings.rename(other.ib, 'Renamed later');
    await syncBoth(other.a, other.b);
    await agree(other.a, other.b);
    const back = await idOf(other.a, 'Renamed later');
    expect(await nodeAt(other.a, back, LINES[1]!)).toBeDefined();
  });

  it('a clock one hour wrong does not let an older change beat a newer one that had seen it', async () => {
    for (const skew of [HOUR, -HOUR]) {
      const { a, b, ia, ib } = await pair(skew);
      await b.repos.openings.rename(ib, 'from b');
      await send(b, a);
      await a.repos.openings.rename(ia, 'from a, after');
      await syncBoth(a, b);
      await agree(a, b);
      expect((await b.repos.openings.list())[0]!.name).toBe('from a, after');
      await b.repos.openings.rename(ib, 'from b, last');
      await syncBoth(a, b);
      expect((await a.repos.openings.list())[0]!.name).toBe('from b, last');
    }
  });

  it('switching colour starts the progress over on both devices', async () => {
    const { a, b, ia, ib } = await pair();
    await review(a, ia, 'e2e4', 'good', T0);
    await syncBoth(a, b);
    await a.repos.openings.switchColor(ia, 'black');
    await syncBoth(a, b);
    await agree(a, b);
    expect((await b.repos.openings.get(ib))!.color).toBe('black');
    expect(await logCount(b)).toBe(0);
  });

  it('changesSince holds only what changed, and is passed on to a third device', async () => {
    const { w, a, b, ia } = await pair();
    const c = await w.device();
    const first = await a.repos.sync.fullPack();
    expect((await a.repos.sync.changesSince(first.upTo)).records).toEqual([]);
    await a.repos.openings.rename(ia, 'new name');
    const next = await a.repos.sync.changesSince(first.upTo);
    expect(next.records.map((r) => r.kind)).toEqual(['opening']);
    await send(a, b, first.upTo);
    await send(b, c);
    await agree(a, b, c);
  });

  it('merging the same pack again changes nothing', async () => {
    const { a, b, ia } = await pair();
    await review(a, ia, 'e2e4', 'good', T0);
    const text = JSON.stringify(await a.repos.sync.fullPack());
    expect(await b.repos.sync.merge(text)).toBeGreaterThan(0);
    const before = await b.repos.db.select(`SELECT * FROM sync_record ORDER BY kind, key`);
    expect(await b.repos.sync.merge(text)).toBe(0);
    expect(await b.repos.db.select(`SELECT * FROM sync_record ORDER BY kind, key`)).toEqual(before);
  });

  it('writes nothing when any part of a pack fails', async () => {
    const { a, b, ia } = await pair();
    await a.repos.openings.rename(ia, 'changed');
    await review(a, ia, 'e2e4', 'good', T0);
    const pack = await a.repos.sync.fullPack();
    pack.records.find((r) => r.kind === 'card')!.data!.due = null; // the database refuses this row
    const before = [await records(b), await contents(b)];
    await expect(b.repos.sync.merge(JSON.stringify(pack))).rejects.toThrow(/NOT NULL/);
    expect([await records(b), await contents(b)]).toEqual(before);
    // and the database is usable afterwards
    await b.repos.settings.set('newPerDay', 3);
    expect(await b.repos.sync.reconcile()).toBe(0);
  });
});

const dir = mkdtempSync(join(tmpdir(), 'repmaster-sync-'));
afterAll(() => {
  closeFileDbs();
  rmSync(dir, { recursive: true, force: true });
});

describe('a restored backup', () => {
  it('gets a new device id and forgets the other devices, and both still converge', async () => {
    const { w, a, ia } = await pair();
    const idA = await a.repos.sync.deviceId();
    await a.repos.sync.setPeer('someone', { sent: 7, received: 9 });
    const path = join(dir, 'backup.db');
    await writeBackup(a.repos.db, path);
    // the device the backup comes from keeps its id and what it knows
    await a.repos.sync.takeNewIdentityIfRestored();
    expect(await a.repos.sync.deviceId()).toBe(idA);
    expect(await a.repos.sync.peer('someone')).toEqual({ sent: 7, received: 9 });

    // restored on another device: the app opens the file (migrate runs at every start)
    const b: Device = { skew: 0, repos: new Repos(await memoryDb(path), () => w.tick()) };
    const idB = await b.repos.sync.deviceId();
    expect(idB).toMatch(/^[0-9a-f]{32}$/);
    expect(idB).not.toBe(idA);
    expect(await b.repos.sync.peer('someone')).toEqual({ sent: 0, received: 0 });
    // and only once: the next start keeps that id
    await b.repos.sync.takeNewIdentityIfRestored();
    expect(await b.repos.sync.deviceId()).toBe(idB);

    const ib = await idOf(b, 'A');
    await review(a, ia, 'e2e4', 'good', T0);
    await a.repos.openings.rename(ia, 'changed on a');
    await review(b, ib, 'e2e4 c7c5 g1f3', 'good', T0 + 1000);
    await createOpening(b, 'B only', 'black', ['e2e4 c7c6']);
    await syncBoth(a, b);
    await agree(a, b);
    expect(await a.repos.openings.list()).toHaveLength(2);
    expect(await logCount(a)).toBe(2);
  });
});

describe('a merge is atomic', () => {
  const everything = async (d: Device) => {
    const tables = await d.repos.db.select<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`);
    const out: Record<string, unknown[]> = {};
    for (const { name } of tables) out[name] = await d.repos.db.select(`SELECT * FROM ${name}`);
    return out;
  };

  // the trigger writes the records first, then the openings and their rows, then the other tables, the settings last
  for (const [where, spoil] of [
    ['in the middle (a card)', (r: SyncRecord) => r.kind === 'card' && ((r.data!.due = null), true)],
    ['at the very end (a setting)', (r: SyncRecord) => r.kind === 'setting' && ((r.data!.value = null), true)],
  ] as const) {
    it(`leaves the database exactly as it was when it fails ${where}`, async () => {
      const { a, b, ia, ib } = await pair();
      await review(b, ib, 'e2e4', 'again', T0);
      await a.repos.openings.rename(ia, 'changed');
      await a.repos.openings.deleteBranch(ia, (await nodeAt(a, ia, 'e2e4 c7c5'))!.id);
      await review(a, ia, 'e2e4', 'good', T0 + 1000);
      await a.repos.analyses.save('Mine', '*', T0);
      await a.repos.settings.set('newPerDay', 4);
      const pack = await a.repos.sync.fullPack();
      expect(pack.records.filter(spoil)).not.toHaveLength(0);

      await b.repos.sync.reconcile();
      const before = await everything(b);
      await expect(b.repos.sync.merge(JSON.stringify(pack))).rejects.toThrow(/NOT NULL/);
      expect(await everything(b)).toEqual(before);
    });
  }

  it('writes every column of the tables it replaces', async () => {
    const w = world();
    const d = await w.device();
    const columns = async (table: string) => (await d.repos.db.select<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)).map((c) => c.name);
    const sql = (await d.repos.db.select<{ sql: string }>(`SELECT sql FROM sqlite_master WHERE name = 'sync_apply_insert'`))[0]!.sql;
    for (const table of ['user_opening', 'move_node', 'review_card', 'review_log', 'learned_line', 'opening_stop', 'puzzle_card', 'puzzle_solved', 'puzzle_log', 'saved_analysis', 'played_game', 'starred_master_game', 'settings']) {
      const listed = new RegExp(`INSERT OR REPLACE INTO ${table} \\(([^)]*)\\)`).exec(sql)![1]!.split(', ');
      const all = (await columns(table)).filter((c) => !(c === 'id' && (table === 'review_log' || table === 'puzzle_log')));
      expect([...listed].sort(), table).toEqual(all.sort());
    }
  });
});

describe('switching colour', () => {
  /** An opening with several replies of the opponent, which become choices when the side changes. */
  const lines = ['e2e4 e7e5 g1f3', 'e2e4 c7c5 g1f3', 'e2e4 e7e6 d2d4', 'd2d4 d7d5'];
  const chosen = async (d: Device, id: number, color: 'white' | 'black') =>
    (await d.repos.openings.getTree(id, color))!.nodes.filter((n) => n.isUserMove).map((n) => `${n.id}:${n.uci}:${n.main}`);

  /** What a switch did before: only whose move it is was changed; the choice was made when the tree was read. */
  async function oldSwitch(d: Device, id: number, color: 'white' | 'black') {
    await d.repos.db.execute(`UPDATE move_node SET is_user_move = CASE WHEN idx > 0 AND substr(fen_before, instr(fen_before, ' ') + 1, 1) = ? THEN 1 ELSE 0 END WHERE user_opening_id = ?`, [color[0]!, id]);
    await d.repos.db.execute(`UPDATE user_opening SET color = ? WHERE id = ?`, [color, id]);
  }

  it('gives the same chosen moves as before, stored at once, also when switching back', async () => {
    const w = world();
    const devices = [await w.device(), await w.device()] as const;
    const ids: number[] = [];
    for (const d of devices) {
      const id = await createOpening(d, 'A', 'white', lines);
      // the user's choice is not the first move in the tree
      const tree = (await d.repos.openings.getTree(id, 'white'))!;
      const second = tree.nodes[0]!.children[1]!;
      await d.repos.openings.setChosen(id, tree.nodes[0]!.children.map((c) => ({ idx: c, main: c === second })));
      ids.push(id);
    }
    const [old, now] = devices;
    for (const color of ['black', 'white', 'black'] as const) {
      await oldSwitch(old, ids[0]!, color);
      await now.repos.openings.switchColor(ids[1]!, color);
      expect(await chosen(now, ids[1]!, color), color).toEqual(await chosen(old, ids[0]!, color));
      // stored as read
      const rows = await now.repos.db.select<{ idx: number; uci: string; main: number }>(`SELECT idx, uci, main FROM move_node WHERE user_opening_id = ? AND is_user_move = 1 ORDER BY idx`, [ids[1]!]);
      expect(rows.map((r) => `${r.idx}:${r.uci}:${r.main === 1}`)).toEqual(await chosen(now, ids[1]!, color));
    }
    expect((await nodeAt(now, ids[1]!, 'd2d4'))).toBeDefined();
  });
});

describe('packs', () => {
  it('refuses a newer format with a clear error', async () => {
    const { a, b } = await pair();
    const pack = { ...(await a.repos.sync.fullPack()), formatVersion: PACK_VERSION + 1 };
    const error = await b.repos.sync.merge(JSON.stringify(pack)).then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(SyncPackError);
    expect((error as SyncPackError).reason).toBe('newer');
    expect((error as Error).message).toContain('Update RepMaster');
  });

  it('refuses what is not a pack', () => {
    for (const text of ['x', '{}', 'null', JSON.stringify({ format: 'repmaster-sync', formatVersion: 1, deviceId: 'a', records: [{ kind: 'secret' }] })]) {
      expect(() => parsePack(text)).toThrow(SyncPackError);
    }
  });

  it('never carries secrets, device settings, caches or fetched games', async () => {
    const { a, b } = await pair();
    const { repos } = a;
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof typeof DEFAULT_SETTINGS)[]) await repos.settings.set(key, DEFAULT_SETTINGS[key]);
    for (const key of ['secret:lichess-token', 'auth:lichess', 'lichessSync:state', 'color:Italian Game', 'curatedRaw', 'meetNote:1']) await repos.settings.setRaw(key, 'TOPSECRET');
    await repos.explorerCache.put('k', 'TOPSECRET', T0);
    const imp = await repos.library.startImport('TOPSECRET', T0);
    await repos.library.addGames(imp, [{ pgn: 'TOPSECRET', white: 'TOPSECRET', black: 'b', result: '*', opening: '', positions: ['x'] }]);
    await repos.library.finishImport(imp);
    await repos.authors.follow('TOPSECRET', T0);

    const pack = await repos.sync.fullPack();
    expect(JSON.stringify(pack)).not.toContain('TOPSECRET');
    expect(pack.records.filter((r) => r.kind === 'setting').map((r) => r.key).sort()).toEqual([...SYNCED_SETTINGS].sort());

    // and a pack that carries one anyway is refused
    const forged = { ...pack, records: [{ kind: 'setting', key: 'secret:lichess-token', stamp: stampOf(T0, 0, 'x'), deleted: false, epoch: '', review: '', data: { value: '"x"' } }] };
    await expect(b.repos.sync.merge(JSON.stringify(forged))).rejects.toThrow(/not synchronised/);
  });
});
