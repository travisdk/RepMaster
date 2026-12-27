/**
 * What is synchronised is a set of records, each with a global identity (kind + key) and a stamp. Two devices agree
 * when they hold the same records; the database tables are made from them (see opening.ts). Merging takes, for each
 * identity, the greater record in one total order, so it does not matter in which order or how often packs arrive.
 */

/** Kinds that belong to an opening: their key starts with the opening's id and "|". */
export const OPENING_KINDS = ['opening', 'node', 'choice', 'card', 'log', 'line', 'stop'] as const;
export const FLAT_KINDS = ['puzzle_card', 'puzzle_solved', 'puzzle_log', 'analysis', 'game', 'starred', 'setting'] as const;
export const KINDS = [...OPENING_KINDS, ...FLAT_KINDS] as const;
export type Kind = (typeof KINDS)[number];

/** The settings that are about training. Everything else in the settings table belongs to the device. */
export const SYNCED_SETTINGS: readonly string[] = [
  'newPerDay',
  'retention',
  'tacticsPerDay',
  'tacticsLevel',
  'playerLevel',
  'buildCoverage',
  'levelChosen',
  'learnPasses',
  'moveNotation',
];

export type Data = Record<string, string | number | null>;

export interface SyncRecord {
  kind: Kind;
  key: string;
  stamp: string;
  deleted: boolean;
  /** Cards only: the stamp of the last removal of this card that this record knows of. */
  epoch: string;
  /** Cards only: the stamp of the latest review. */
  review: string;
  /** Null for a removed record, except openings and moves, which keep theirs so that they can come back. */
  data: Data | null;
}

export const recordId = (kind: string, key: string): string => `${kind}|${key}`;
export const openingOf = (r: { kind: string; key: string }): string =>
  (OPENING_KINDS as readonly string[]).includes(r.kind) ? (r.key.split('|', 1)[0] ?? '') : '';

export const isCard = (kind: string): boolean => kind === 'card' || kind === 'puzzle_card';

/** JSON with the keys in order, so equal data is equal text. */
export function canonical(data: Data | null): string {
  if (data === null) return 'null';
  return `{${Object.keys(data)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${JSON.stringify(data[k])}`)
    .join(',')}}`;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The newer of two records of the same identity is the greater one.
 * - Everything but cards: the newest stamp.
 * - Cards: first the newest of "latest review" and "latest known removal", so the card takes the state of the latest
 *   review, and a removal wins over older reviews only. A card that was never reviewed loses to both.
 */
export function compareRecords(a: SyncRecord, b: SyncRecord): number {
  const card = isCard(a.kind);
  const primary = (r: SyncRecord) => (!card || r.deleted ? r.stamp : r.review > r.epoch ? r.review : r.epoch);
  return (
    cmp(primary(a), primary(b)) ||
    Number(!a.deleted) - Number(!b.deleted) ||
    cmp(a.review, b.review) ||
    cmp(a.stamp, b.stamp) ||
    cmp(canonical(a.data), canonical(b.data))
  );
}

/** The records of `incoming` that replace what is in `local` (one per identity). */
export function winners(local: ReadonlyMap<string, SyncRecord>, incoming: readonly SyncRecord[]): SyncRecord[] {
  const out = new Map<string, SyncRecord>();
  for (const r of incoming) {
    const id = recordId(r.kind, r.key);
    const current = out.get(id) ?? local.get(id);
    if (!current || compareRecords(r, current) > 0) out.set(id, r);
  }
  return [...out.values()];
}
