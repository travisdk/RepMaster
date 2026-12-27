/** The migration to synchronisation, on a database as the released version (schema 14) left it. */
import { describe, expect, it } from 'vitest';
import type { SqlDriver, SqlValue } from '../../src/data/driver';
import { Repos } from '../../src/data/repositories';
import { MIGRATIONS, migrate } from '../../src/data/schema';
import { contents, createOpening, send, T0, world } from './syncHelpers';
import type { Device } from './syncHelpers';
import { DatabaseSync } from 'node:sqlite';

const TABLES = ['settings', 'user_opening', 'move_node', 'review_card', 'review_log', 'learned_line', 'opening_stop', 'puzzle_card', 'puzzle_solved', 'puzzle_log', 'saved_analysis', 'played_game', 'starred_master_game'];

/** An empty database of schema 14. */
function oldDb(): SqlDriver {
  const db = new DatabaseSync(':memory:');
  for (const group of MIGRATIONS.slice(0, 14)) for (const sql of group) db.exec(sql);
  db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO meta VALUES ('schema_version', '14')`);
  return {
    async execute(sql, params: SqlValue[] = []) {
      const r = db.prepare(sql).run(...params);
      return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
    },
    async select<T>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
  };
}

/** Openings with cards, log and more, made by the app and then copied into a schema 14 database. */
async function copyOfOld(): Promise<SqlDriver> {
  const source = await world().device();
  const { repos } = source;
  const id = await createOpening(source, 'A', 'white', ['e2e4 e7e5 g1f3', 'e2e4 c7c5', 'd2d4 d7d5']);
  await createOpening(source, 'B', 'black', ['e2e4 c7c6 d2d4 d7d5']);
  const tree = (await repos.openings.getTree(id, 'white'))!;
  await repos.cards.ensureCards(id, tree.nodes.filter((n) => n.isUserMove).map((n) => n.id), T0);
  await repos.cards.makeDueNow(id, [1], T0);
  await repos.db.execute(`UPDATE review_card SET reps = 3, last_review = ? WHERE node_idx = 1`, [T0 + 50]);
  await repos.db.execute(`INSERT INTO review_log (user_opening_id, node_idx, rating, state_before, due, stability, difficulty, scheduled_days, reviewed_at, duration_ms, wrong_attempts, hint_used, was_new) VALUES (?, 1, 'good', 0, 1, 1, 1, 1, ?, 800, 0, 0, 1)`, [id, T0 + 50]);
  await repos.openings.markLineLearned(id, 3, T0);
  await repos.extend.addStop(id, 'k w KQkq -');
  await repos.analyses.save('Mine', '*', T0);
  await repos.games.add({ playedAt: T0, level: 2, color: 'white', result: '1-0', reason: 'mate', opening: '', hints: 0, pgn: '*' });
  await repos.settings.set('newPerDay', 6);
  await repos.settings.set('theme', 'dark');

  const old = oldDb();
  for (const table of TABLES) {
    const columns = (await old.select<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)).map((c) => c.name);
    for (const row of await repos.db.select(`SELECT * FROM ${table}`)) {
      await old.execute(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`, columns.map((c) => row[c]!));
    }
  }
  return old;
}

const dump = async (db: SqlDriver) => {
  const out: Record<string, unknown[]> = {};
  // the columns added since (ids for synchronisation, the parent of a sub-opening) are not data of the old database
  for (const table of TABLES) out[table] = (await db.select(`SELECT * FROM ${table}`)).map(({ uid: _uid, parent_uid: _parent, ...row }) => row);
  return out;
};

describe('the migration to synchronisation', () => {
  it('gives everything ids and stamps and changes no data', async () => {
    const db = await copyOfOld();
    const before = await dump(db);
    await migrate(db);
    expect(await dump(db)).toEqual(before);
    // no opening from before has a parent
    expect(await db.select(`SELECT 1 FROM user_opening WHERE parent_uid IS NOT NULL`)).toEqual([]);
    const repos = new Repos(db);
    expect((await db.select<{ uid: string }>(`SELECT uid FROM user_opening`)).every((r) => /^m-\d+-\d+$/.test(r.uid))).toBe(true);
    const kinds = new Set((await db.select<{ kind: string }>(`SELECT kind FROM sync_record`)).map((r) => r.kind));
    expect([...kinds].sort()).toEqual(['analysis', 'card', 'choice', 'game', 'line', 'log', 'node', 'opening', 'setting', 'stop']);
    expect(await repos.sync.reconcile()).toBe(0);
    await migrate(db);
    expect(await repos.sync.reconcile()).toBe(0);

    // a full pack gives an empty device the same data
    const old: Device = { skew: 0, repos };
    const fresh = await world().device();
    await send(old, fresh);
    // the theme belongs to the device and stays behind
    expect((await fresh.repos.settings.load()).theme).toBe('light');
    await old.repos.settings.deleteRaw('theme');
    expect(await contents(fresh)).toBe(await contents(old));
  });

  it('two copies of one database name the same things the same, and a later change is newer than both', async () => {
    const [first, second] = [await copyOfOld(), await copyOfOld()];
    await migrate(first);
    await migrate(second);
    const a: Device = { skew: 0, repos: new Repos(first) };
    const b: Device = { skew: 0, repos: new Repos(second) };
    const id = (await a.repos.openings.list()).find((o) => o.name === 'A')!.id;
    await a.repos.openings.rename(id, 'renamed');
    await send(a, b);
    await send(b, a);
    expect((await b.repos.openings.list()).map((o) => o.name).sort()).toEqual(['B', 'renamed']);
    expect(await contents(b)).toBe(await contents(a));
  });
});
