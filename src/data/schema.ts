import type { SqlDriver } from './driver';
import { SyncStore } from './repositories';

/**
 * The trigger that writes a sync (see migration 15). A column added to one of the tables it writes needs a new migration
 * that drops the trigger and makes it again with the column, as migration 16 does.
 */
const APPLY_TRIGGER = `CREATE TRIGGER IF NOT EXISTS sync_apply_insert AFTER INSERT ON sync_apply BEGIN
     SELECT RAISE(ABORT, 'sync: changed meanwhile') WHERE (SELECT value FROM meta WHERE key = 'sync_clock') IS NOT json_extract(NEW.ops, '$.expect');
     INSERT OR REPLACE INTO sync_record (kind, key, uid, stamp, deleted, epoch, review, data, seq)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]') FROM json_each(NEW.ops, '$.records');
     DELETE FROM move_node WHERE user_opening_id IN (SELECT value FROM json_each(NEW.ops, '$.clear'));
     DELETE FROM review_card WHERE user_opening_id IN (SELECT value FROM json_each(NEW.ops, '$.clear'));
     DELETE FROM review_log WHERE user_opening_id IN (SELECT value FROM json_each(NEW.ops, '$.clear'));
     DELETE FROM learned_line WHERE user_opening_id IN (SELECT value FROM json_each(NEW.ops, '$.clear'));
     DELETE FROM opening_stop WHERE user_opening_id IN (SELECT value FROM json_each(NEW.ops, '$.clear'));
     DELETE FROM opening_coverage WHERE user_opening_id IN (SELECT value FROM json_each(NEW.ops, '$.clear'));
     DELETE FROM user_opening WHERE id IN (SELECT value FROM json_each(NEW.ops, '$.drop'));
     INSERT OR REPLACE INTO user_opening (id, uid, name, color, catalog_opening_id, source_kind, source_study_id, source_chapter_id, source_url, author, start_fen, created_at, build_opts)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]'), json_extract(value, '$[9]'), json_extract(value, '$[10]'), json_extract(value, '$[11]'), json_extract(value, '$[12]') FROM json_each(NEW.ops, '$.openings');
     INSERT OR REPLACE INTO move_node (user_opening_id, idx, parent_idx, ply, san, uci, fen_before, fen, comment, shapes, is_user_move, source, main, trained, decided, parked)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]'), json_extract(value, '$[9]'), json_extract(value, '$[10]'), json_extract(value, '$[11]'), json_extract(value, '$[12]'), json_extract(value, '$[13]'), json_extract(value, '$[14]'), json_extract(value, '$[15]') FROM json_each(NEW.ops, '$.nodes');
     INSERT OR REPLACE INTO review_card (user_opening_id, node_idx, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, fails, created_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]'), json_extract(value, '$[9]'), json_extract(value, '$[10]'), json_extract(value, '$[11]'), json_extract(value, '$[12]') FROM json_each(NEW.ops, '$.cards');
     INSERT OR REPLACE INTO review_log (user_opening_id, node_idx, rating, state_before, due, stability, difficulty, scheduled_days, reviewed_at, duration_ms, wrong_attempts, hint_used, was_new)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]'), json_extract(value, '$[9]'), json_extract(value, '$[10]'), json_extract(value, '$[11]'), json_extract(value, '$[12]') FROM json_each(NEW.ops, '$.log');
     INSERT OR REPLACE INTO learned_line (user_opening_id, leaf_idx, learned_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(NEW.ops, '$.lines');
     INSERT OR REPLACE INTO opening_stop (user_opening_id, pos_key)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(NEW.ops, '$.stops');
     DELETE FROM puzzle_card WHERE puzzle_id IN (SELECT value FROM json_each(NEW.ops, '$.dropPuzzleCards'));
     INSERT OR REPLACE INTO puzzle_card (puzzle_id, fen, moves, rating, game, opening, color, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, last_review, fails, created_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]'), json_extract(value, '$[9]'), json_extract(value, '$[10]'), json_extract(value, '$[11]'), json_extract(value, '$[12]'), json_extract(value, '$[13]'), json_extract(value, '$[14]'), json_extract(value, '$[15]'), json_extract(value, '$[16]'), json_extract(value, '$[17]') FROM json_each(NEW.ops, '$.puzzleCards');
     DELETE FROM puzzle_solved WHERE puzzle_id IN (SELECT value FROM json_each(NEW.ops, '$.dropSolved'));
     INSERT OR REPLACE INTO puzzle_solved (puzzle_id, solved_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(NEW.ops, '$.solved');
     DELETE FROM puzzle_log WHERE puzzle_id || '|' || at || '|' || kind || '|' || correct IN (SELECT value FROM json_each(NEW.ops, '$.dropPuzzleLog'));
     INSERT OR REPLACE INTO puzzle_log (puzzle_id, correct, kind, at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]') FROM json_each(NEW.ops, '$.puzzleLog');
     DELETE FROM saved_analysis WHERE uid IN (SELECT value FROM json_each(NEW.ops, '$.dropAnalyses'));
     INSERT OR REPLACE INTO saved_analysis (id, uid, name, pgn, updated_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]') FROM json_each(NEW.ops, '$.analyses');
     DELETE FROM played_game WHERE uid IN (SELECT value FROM json_each(NEW.ops, '$.dropGames'));
     INSERT OR REPLACE INTO played_game (id, uid, played_at, level, color, result, reason, opening, hints, pgn, status, game_type, start_fen, ucis, plies, deviation_ply, eco, updated_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]'), json_extract(value, '$[9]'), json_extract(value, '$[10]'), json_extract(value, '$[11]'), json_extract(value, '$[12]'), json_extract(value, '$[13]'), json_extract(value, '$[14]'), json_extract(value, '$[15]'), json_extract(value, '$[16]'), json_extract(value, '$[17]') FROM json_each(NEW.ops, '$.games');
     DELETE FROM starred_master_game WHERE id IN (SELECT value FROM json_each(NEW.ops, '$.dropStarred'));
     INSERT OR REPLACE INTO starred_master_game (id, pgn, white, black, white_rating, black_rating, year, result, saved_at)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]') FROM json_each(NEW.ops, '$.starred');
     DELETE FROM settings WHERE key IN (SELECT value FROM json_each(NEW.ops, '$.dropSettings'));
     INSERT OR REPLACE INTO settings (key, value)
       SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(NEW.ops, '$.settings');
     INSERT OR REPLACE INTO meta (key, value) VALUES ('sync_clock', json_extract(NEW.ops, '$.clock')), ('sync_seq', json_extract(NEW.ops, '$.seq'));
     DELETE FROM sync_apply;
    END`;

/** The same trigger with the parent of an opening (migration 16). */
const APPLY_TRIGGER_PARENT = APPLY_TRIGGER.replace('created_at, build_opts)', 'created_at, build_opts, parent_uid)').replace(
  `json_extract(value, '$[12]') FROM json_each(NEW.ops, '$.openings')`,
  `json_extract(value, '$[12]'), json_extract(value, '$[13]') FROM json_each(NEW.ops, '$.openings')`,
);

/** Append-only list of migrations. Never edit one that has shipped. */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,

    // Lichess studies indexed from followed/curated authors (a local cache; authors keep their rights).
    `CREATE TABLE IF NOT EXISTS study (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      source_url TEXT NOT NULL,
      license TEXT NOT NULL DEFAULT 'author-owned',
      updated_at INTEGER NOT NULL DEFAULT 0,
      last_modified TEXT,
      state TEXT NOT NULL DEFAULT 'pending',
      chapter_count INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS idx_study_author ON study(author)`,
    `CREATE TABLE IF NOT EXISTS study_chapter (
      id TEXT PRIMARY KEY,
      study_id TEXT NOT NULL,
      chapter_id TEXT NOT NULL,
      name TEXT NOT NULL,
      eco TEXT,
      opening TEXT,
      orientation TEXT,
      pgn TEXT NOT NULL,
      matched_opening_id TEXT,
      match_via TEXT NOT NULL DEFAULT 'none',
      plies INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS idx_chapter_study ON study_chapter(study_id)`,
    `CREATE INDEX IF NOT EXISTS idx_chapter_opening ON study_chapter(matched_opening_id)`,

    `CREATE TABLE IF NOT EXISTS followed_author (
      username TEXT PRIMARY KEY,
      origin TEXT NOT NULL,            -- 'curated' | 'user'
      reason TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      listed_at INTEGER,
      added_at INTEGER NOT NULL
    )`,

    // What the user trains. 'mode' keeps room for the later Play phase.
    `CREATE TABLE IF NOT EXISTS user_opening (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      catalog_opening_id TEXT,
      source_kind TEXT NOT NULL,       -- 'study' | 'chapter' | 'pgn'
      source_study_id TEXT,
      source_chapter_id TEXT,
      source_url TEXT,
      author TEXT,
      start_fen TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS move_node (
      user_opening_id INTEGER NOT NULL,
      idx INTEGER NOT NULL,
      parent_idx INTEGER,
      ply INTEGER NOT NULL,
      san TEXT NOT NULL,
      uci TEXT NOT NULL,
      fen_before TEXT NOT NULL,
      fen TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      shapes TEXT NOT NULL DEFAULT '[]',
      is_user_move INTEGER NOT NULL,
      PRIMARY KEY (user_opening_id, idx)
    )`,
    `CREATE TABLE IF NOT EXISTS review_card (
      user_opening_id INTEGER NOT NULL,
      node_idx INTEGER NOT NULL,
      due INTEGER NOT NULL,
      stability REAL NOT NULL,
      difficulty REAL NOT NULL,
      scheduled_days REAL NOT NULL,
      learning_steps INTEGER NOT NULL,
      reps INTEGER NOT NULL,
      lapses INTEGER NOT NULL,
      state INTEGER NOT NULL,
      last_review INTEGER,
      fails INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_opening_id, node_idx)
    )`,
    `CREATE TABLE IF NOT EXISTS review_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_opening_id INTEGER NOT NULL,
      node_idx INTEGER NOT NULL,
      rating TEXT NOT NULL,
      state_before INTEGER NOT NULL,
      due INTEGER NOT NULL,
      stability REAL NOT NULL,
      difficulty REAL NOT NULL,
      scheduled_days REAL NOT NULL,
      reviewed_at INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      wrong_attempts INTEGER NOT NULL,
      hint_used INTEGER NOT NULL,
      was_new INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_log_time ON review_log(reviewed_at)`,
    // Opening lines the user has finished reviewing in Learn mode.
    `CREATE TABLE IF NOT EXISTS learned_line (
      user_opening_id INTEGER NOT NULL,
      leaf_idx INTEGER NOT NULL,
      learned_at INTEGER NOT NULL,
      PRIMARY KEY (user_opening_id, leaf_idx)
    )`,
  ],
  // 2: count failed indexing attempts so a broken study is retried only a few times
  [`ALTER TABLE study ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0`],
  // 3: tactics puzzles. Failed puzzles become FSRS cards; cleanly solved ones are remembered so they are not shown again.
  [
    `CREATE TABLE IF NOT EXISTS puzzle_card (
      puzzle_id TEXT PRIMARY KEY,
      fen TEXT NOT NULL,
      moves TEXT NOT NULL,
      rating INTEGER NOT NULL,
      game TEXT NOT NULL,
      opening TEXT NOT NULL,           -- JSON array: family, variant, sub-variant
      color TEXT NOT NULL,
      due INTEGER NOT NULL,
      stability REAL NOT NULL,
      difficulty REAL NOT NULL,
      scheduled_days REAL NOT NULL,
      learning_steps INTEGER NOT NULL,
      reps INTEGER NOT NULL,
      lapses INTEGER NOT NULL,
      state INTEGER NOT NULL,
      last_review INTEGER,
      fails INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS puzzle_solved (puzzle_id TEXT PRIMARY KEY, solved_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS puzzle_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      puzzle_id TEXT NOT NULL,
      correct INTEGER NOT NULL,
      kind TEXT NOT NULL,              -- 'new' (from the Tactics button) | 'review' (a failed puzzle coming back)
      at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_puzzle_log_at ON puzzle_log(at)`,
  ],
  // 4: built repertoires (where each move comes from, and the choices the repertoire was built with) and the explorer cache
  [
    `ALTER TABLE move_node ADD COLUMN source TEXT`,
    `ALTER TABLE user_opening ADD COLUMN build_opts TEXT`,
    `CREATE TABLE IF NOT EXISTS explorer_cache (
      key TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    )`,
  ],
  // 5: lines the user ended on purpose ("my line stops here"), and how much of the user's games an opening covers
  [
    `CREATE TABLE IF NOT EXISTS opening_stop (
      user_opening_id INTEGER NOT NULL,
      pos_key TEXT NOT NULL,           -- first four FEN fields: survives renumbering and transpositions
      PRIMARY KEY (user_opening_id, pos_key)
    )`,
    `CREATE TABLE IF NOT EXISTS opening_coverage (
      user_opening_id INTEGER PRIMARY KEY,
      coverage REAL NOT NULL,
      computed_at INTEGER NOT NULL
    )`,
  ],
  // 6: saved analyses ("My analyses") and games played against the computer ("My games")
  [
    `CREATE TABLE IF NOT EXISTS saved_analysis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      pgn TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS played_game (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      played_at INTEGER NOT NULL,
      level INTEGER NOT NULL,
      color TEXT NOT NULL,             -- the side the user played
      result TEXT NOT NULL,            -- 1-0, 0-1, 1/2-1/2
      reason TEXT NOT NULL,
      opening TEXT NOT NULL DEFAULT '',
      hints INTEGER NOT NULL DEFAULT 0,
      pgn TEXT NOT NULL
    )`,
  ],
  // Roles of the user's moves: a position can have several of them. Each has a role (main or alternative) and can be
  // trained or only accepted. Existing data: the first move of a position is main, all stay trained, nothing is asked.
  [
    `ALTER TABLE move_node ADD COLUMN main INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE move_node ADD COLUMN trained INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE move_node ADD COLUMN decided INTEGER NOT NULL DEFAULT 1`,
    `UPDATE move_node SET main = 0 WHERE is_user_move = 1 AND EXISTS (
       SELECT 1 FROM move_node m2 WHERE m2.user_opening_id = move_node.user_opening_id AND m2.is_user_move = 1
         AND m2.fen_before = move_node.fen_before AND m2.idx < move_node.idx)`,
  ],
  // 8: games against the computer are saved while they are played ("ongoing" can be continued), with their moves,
  // the ply where they left the user's repertoire and the opening code. Games saved before are "finished" free games.
  [
    `ALTER TABLE played_game ADD COLUMN status TEXT NOT NULL DEFAULT 'finished'`,
    `ALTER TABLE played_game ADD COLUMN game_type TEXT NOT NULL DEFAULT 'free'`,
    `ALTER TABLE played_game ADD COLUMN start_fen TEXT NOT NULL DEFAULT 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'`,
    `ALTER TABLE played_game ADD COLUMN ucis TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE played_game ADD COLUMN plies INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE played_game ADD COLUMN deviation_ply INTEGER`,
    `ALTER TABLE played_game ADD COLUMN eco TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE played_game ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0`,
    `UPDATE played_game SET updated_at = played_at`,
  ],
  // 9: one chosen move per position. `main` says which move is chosen (0 = set aside). `trained` is the move is
  // trained: chosen, and not below a set-aside move. No question is left open any more (the choice is made in
  // "Clean up"). Cards of set-aside moves are kept, so nothing is lost if the user chooses them later.
  [
    `UPDATE move_node SET trained = main WHERE is_user_move = 1`,
    // a move below a set-aside move is not trained either (the chosen moves below it included)
    `WITH RECURSIVE below(oid, idx) AS (
       SELECT user_opening_id, idx FROM move_node WHERE is_user_move = 1 AND main = 0
       UNION ALL
       SELECT m.user_opening_id, m.idx FROM move_node m JOIN below b ON m.user_opening_id = b.oid AND m.parent_idx = b.idx
     )
     UPDATE move_node SET trained = 0 WHERE EXISTS (SELECT 1 FROM below b WHERE b.oid = move_node.user_opening_id AND b.idx = move_node.idx)`,
    `UPDATE move_node SET decided = 1 WHERE is_user_move = 1`,
  ],
  // master games the user starred (kept for offline viewing) and the user's own PGN collections
  [
    `CREATE TABLE IF NOT EXISTS starred_master_game (
      id TEXT PRIMARY KEY, pgn TEXT NOT NULL, white TEXT NOT NULL, black TEXT NOT NULL,
      white_rating INTEGER, black_rating INTEGER, year INTEGER, result TEXT NOT NULL, saved_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS pgn_import (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, status TEXT NOT NULL, games INTEGER NOT NULL DEFAULT 0, started_at INTEGER NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS pgn_game (
      id INTEGER PRIMARY KEY AUTOINCREMENT, import_id INTEGER NOT NULL, white TEXT NOT NULL, black TEXT NOT NULL,
      year INTEGER, result TEXT NOT NULL, opening TEXT NOT NULL, pgn TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS pgn_game_import ON pgn_game (import_id)`,
    `CREATE TABLE IF NOT EXISTS pgn_position (fen TEXT NOT NULL, game_id INTEGER NOT NULL, PRIMARY KEY (fen, game_id))`,
    `CREATE INDEX IF NOT EXISTS pgn_position_game ON pgn_position (game_id)`,
  ],
  // model games per line: the master games that followed a line longest (references and the counted result, not PGN)
  [
    `CREATE TABLE IF NOT EXISTS model_games (
      key TEXT PRIMARY KEY, color TEXT NOT NULL, result TEXT NOT NULL, fetched_at INTEGER NOT NULL)`,
  ],
  // the ECO code of every game of the collection, upper case, so a search for "B1" is a range in an index
  [
    `ALTER TABLE pgn_game ADD COLUMN eco TEXT NOT NULL DEFAULT ''`,
    `CREATE INDEX IF NOT EXISTS pgn_game_eco ON pgn_game (eco)`,
  ],
  // the Lichess games already fetched into a synced collection, so none is added twice
  [
    `CREATE TABLE IF NOT EXISTS lichess_game (import_id INTEGER NOT NULL, lichess_id TEXT NOT NULL, PRIMARY KEY (import_id, lichess_id))`,
  ],
  // 14: a branch the user has set aside ("parked"): its top move is marked, everything below it hangs on the mark.
  // Nothing is deleted: cards, the review log and learned lines of the branch stay, and come back with "restore".
  // Existing moves are not parked, so their meaning does not change.
  [`ALTER TABLE move_node ADD COLUMN parked INTEGER NOT NULL DEFAULT 0`],
  // 15: synchronisation between the user's own devices (see core/sync). Openings, analyses and games get an id that is
  // the same on every device; sync_record holds one stamped record per synchronised thing, removed things included.
  // The records of existing data are written right after (SyncStore.backfill). Ids of existing rows are made from
  // their time and local number, so two copies of one database name the same row the same.
  [
    `ALTER TABLE user_opening ADD COLUMN uid TEXT`,
    `UPDATE user_opening SET uid = 'm-' || created_at || '-' || id`,
    `ALTER TABLE saved_analysis ADD COLUMN uid TEXT`,
    `UPDATE saved_analysis SET uid = 'm-' || updated_at || '-' || id`,
    `ALTER TABLE played_game ADD COLUMN uid TEXT`,
    `UPDATE played_game SET uid = 'm-' || played_at || '-' || id`,
    `CREATE TABLE IF NOT EXISTS sync_record (
      kind TEXT NOT NULL, key TEXT NOT NULL, uid TEXT NOT NULL, stamp TEXT NOT NULL, deleted INTEGER NOT NULL,
      epoch TEXT NOT NULL, review TEXT NOT NULL, data TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (kind, key))`,
    `CREATE INDEX IF NOT EXISTS idx_sync_uid ON sync_record(uid)`,
    `CREATE INDEX IF NOT EXISTS idx_sync_seq ON sync_record(seq)`,
    `INSERT OR IGNORE INTO meta (key, value) VALUES ('device_id', lower(hex(randomblob(16)))), ('sync_clock', ''), ('sync_seq', '0')`,
    `CREATE TABLE IF NOT EXISTS sync_peer (device_id TEXT PRIMARY KEY, sent INTEGER NOT NULL, received INTEGER NOT NULL)`,
    // ATOMIC WRITES OF A SYNC: one statement and a trigger.
    //
    // Why: a merge changes many tables, and all of it or none of it must happen. The desktop and Android app reach the
    // database through tauri-plugin-sql, which has a pool of connections: each execute() may run on another one, so
    // BEGIN, the writes and COMMIT sent one by one would not be one transaction (and a failure could leave one open on
    // a pooled connection). SQLite does guarantee that a single statement, together with everything its triggers do,
    // either happens completely or not at all.
    //
    // How: the app works out every change first (no writes), puts them in one JSON object and runs the one statement
    // INSERT INTO sync_apply (ops). The trigger below unpacks the lists with json_each and writes them: rows as arrays in
    // the column order written here (SyncStore.materialize and Batch must give the same order), lists to delete as arrays
    // of keys. Any error (a constraint, bad JSON, the RAISE) rolls back the whole statement. The row in sync_apply is
    // removed by the trigger itself, so the table is always empty.
    //
    // The RAISE at the top refuses the statement if the clock in meta is no longer the one the changes were worked out
    // from, that is, if something else has stamped in between.
    //
    // A column added to any of these tables must be added to this trigger (a new migration that drops and makes it
    // again) and to the lists in core/sync; rows of an opening that is merged are deleted and written anew. A test
    // checks that no column is left out.
    `CREATE TABLE IF NOT EXISTS sync_apply (ops TEXT NOT NULL)`,
    APPLY_TRIGGER,
  ],
  // 16: an opening can hang under another one of the same colour (a sub-opening). The parent is named by its global id,
  // so it means the same on every device. Openings from before have none.
  [
    `ALTER TABLE user_opening ADD COLUMN parent_uid TEXT`,
    `UPDATE sync_record SET data = json_set(data, '$.parent_uid', NULL) WHERE kind = 'opening' AND data <> 'null'`,
    `DROP TRIGGER IF EXISTS sync_apply_insert`,
    APPLY_TRIGGER_PARENT,
  ],
  // 17: "My mistakes". The evaluation of a position, once worked out, and what an analysis found per opening (0: the
  // last analysis as a whole). Both belong to this device and can be made again, so neither is synchronised.
  [
    `CREATE TABLE IF NOT EXISTS position_eval (key TEXT PRIMARY KEY, cp INTEGER, mate INTEGER, best TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS mistake_report (opening_id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  ],
];

export async function migrate(db: SqlDriver): Promise<void> {
  await db.execute(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const rows = await db.select<{ value: string }>(`SELECT value FROM meta WHERE key = 'schema_version'`);
  let version = rows[0] ? Number(rows[0].value) : 0;
  while (version < MIGRATIONS.length) {
    for (const sql of MIGRATIONS[version]!) await db.execute(sql);
    version++;
    await db.execute(`INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [
      String(version),
    ]);
  }
  const sync = new SyncStore(db);
  await sync.takeNewIdentityIfRestored(); // before anything is stamped
  await sync.backfill();
}
