/** A change pack: the records one device sends to another, as versioned JSON. */
import { STAMP_PATTERN } from './clock';
import { CARD_FIELDS, LOG_FIELDS, OPENING_FIELDS } from './opening';
import { isCard, KINDS, SYNCED_SETTINGS } from './record';
import type { Data, Kind, SyncRecord } from './record';

export const PACK_FORMAT = 'repmaster-sync';
/** Raise when an older app could not merge a pack correctly (a new kind, field or rule). */
export const PACK_VERSION = 2;

export interface SyncPack {
  format: typeof PACK_FORMAT;
  formatVersion: number;
  deviceId: string;
  appVersion: string;
  /** The sender's change number the pack starts after; 0 for a full pack. */
  since: number;
  /** Give this as `since` the next time, to get what has changed after this pack. */
  upTo: number;
  records: SyncRecord[];
}

export class SyncPackError extends Error {
  constructor(
    readonly reason: 'invalid' | 'newer',
    message: string,
  ) {
    super(message);
    this.name = 'SyncPackError';
  }
}

export const PUZZLE_CARD_FIELDS = ['fen', 'moves', 'rating', 'game', 'opening', 'color', ...CARD_FIELDS] as const;
export const ANALYSIS_FIELDS = ['name', 'pgn', 'updated_at'] as const;
export const GAME_FIELDS = ['played_at', 'level', 'color', 'result', 'reason', 'opening', 'hints', 'pgn', 'status', 'game_type', 'start_fen', 'ucis', 'plies', 'deviation_ply', 'eco', 'updated_at'] as const;
export const STARRED_FIELDS = ['pgn', 'white', 'black', 'white_rating', 'black_rating', 'year', 'result', 'saved_at'] as const;

const FIELDS: Record<Kind, readonly string[]> = {
  opening: OPENING_FIELDS,
  node: ['born', 'ply', 'san', 'uci', 'fen', 'comment', 'shapes', 'source', 'parked'],
  choice: ['uci'],
  card: CARD_FIELDS,
  log: LOG_FIELDS,
  line: ['learned_at'],
  stop: [],
  puzzle_card: PUZZLE_CARD_FIELDS,
  puzzle_solved: ['solved_at'],
  puzzle_log: ['puzzle_id', 'correct', 'kind', 'at'],
  analysis: ANALYSIS_FIELDS,
  game: GAME_FIELDS,
  starred: STARRED_FIELDS,
  setting: ['value'],
};

const invalid = (what: string) => new SyncPackError('invalid', `Not a usable sync pack: ${what}`);

function record(value: unknown, i: number): SyncRecord {
  const r = value as Partial<SyncRecord> | null;
  const stamp = (s: unknown) => typeof s === 'string' && (s === '' || STAMP_PATTERN.test(s));
  if (!r || typeof r !== 'object') throw invalid(`record ${i}`);
  if (!KINDS.includes(r.kind as Kind)) throw invalid(`record ${i} is of an unknown kind`);
  const kind = r.kind as Kind;
  if (typeof r.key !== 'string' || !r.stamp || !stamp(r.stamp) || typeof r.deleted !== 'boolean' || !stamp(r.epoch) || !stamp(r.review)) throw invalid(`record ${i} (${kind})`);
  // settings of the device, secrets and the like are never taken in, whatever a pack says
  if (kind === 'setting' && !SYNCED_SETTINGS.includes(r.key)) throw invalid(`the setting "${r.key}" is not synchronised`);
  // a pack of version 1 has no parent of an opening: it has none
  const data = kind === 'opening' && r.data ? { parent_uid: null, ...r.data } : (r.data ?? null);
  const needsData = !r.deleted || kind === 'opening' || kind === 'node';
  if (needsData) {
    if (!data || typeof data !== 'object') throw invalid(`record ${i} (${kind}) has no data`);
    for (const f of FIELDS[kind]) {
      const v = (data as Data)[f];
      if (v !== null && typeof v !== 'string' && typeof v !== 'number') throw invalid(`record ${i} (${kind}) lacks "${f}"`);
    }
  }
  return { kind, key: r.key, stamp: r.stamp, deleted: r.deleted, epoch: isCard(kind) ? r.epoch! : '', review: isCard(kind) ? r.review! : '', data: needsData ? data : null };
}

export function parsePack(text: string): SyncPack {
  let p: Partial<SyncPack>;
  try {
    p = JSON.parse(text) as Partial<SyncPack>;
  } catch {
    throw invalid('it is not JSON');
  }
  if (!p || p.format !== PACK_FORMAT || !Number.isInteger(p.formatVersion)) throw invalid('it is not a RepMaster sync pack');
  if (p.formatVersion! > PACK_VERSION) {
    throw new SyncPackError(
      'newer',
      `This sync pack has format version ${p.formatVersion} (from RepMaster ${String(p.appVersion)}); this app reads up to version ${PACK_VERSION}. Update RepMaster on this device.`,
    );
  }
  if (p.formatVersion! < 1) throw invalid(`unknown format version ${p.formatVersion}`);
  if (typeof p.deviceId !== 'string' || !Array.isArray(p.records)) throw invalid('the device id or the records are missing');
  return { ...(p as SyncPack), records: p.records.map(record) };
}
