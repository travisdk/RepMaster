import type { Catalog } from './catalog';
import { collectionName } from './gameSource';
import type { HttpClient, HttpResponse } from './lichess';
import { SyncCollectionRemoved } from './lichessGames';
import { pgnGames } from './libraryImport';
import type { ImportStore } from './libraryImport';
import { LIBRARY_CHUNK, summarizeGame } from './masters';

/**
 * The user's own games from Chess.com's public Published-Data API (read only, no login): the list of months, and a month's
 * games as PGN. Nothing else is asked, and nothing is sent but the username in the address.
 */
export const CHESSCOM_API = 'https://api.chess.com/pub';

/** Chess.com gives no number for how long to wait after a 429: the same as for Lichess. */
export const CHESSCOM_RATE_WAIT_MS = 60_000;
const RATE_TRIES = 3;
/** A month counts as over this long after it ended, so no game at the turn of the month is missed (time zones). */
const MONTH_GRACE_MS = 2 * 24 * 60 * 60 * 1000;

/** Where the settings table keeps the state. */
export const CHESSCOM_SYNC_KEY = 'chesscom_sync_state';

export class ChessComError extends Error {
  constructor(public status: number) {
    super(`Chess.com answered ${status}`);
  }
}

export class ChessComNotFound extends Error {
  constructor() {
    super('No such user at Chess.com');
  }
}

class Stopped extends Error {}

/** How to ask for a month only if it has changed. */
export interface MonthTag {
  etag?: string;
  lastModified?: string;
}

export interface ChessComSyncState {
  username: string;
  importId: number;
  /** By "YYYY/MM". A month that was over when it was fetched is `done` and never asked for again. */
  months: Record<string, MonthTag & { done?: boolean }>;
  lastSyncAt?: number;
}

type Signal = { aborted: boolean };

export interface ChessComApiOptions {
  userAgent: string;
  wait?: (ms: number) => Promise<void>;
  rateWaitMs?: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const validName = (name: string) => /^[A-Za-z0-9_-]+$/.test(name);

export class ChessComApi {
  /** Every request waits for the one before it: Chess.com allows any number in a row, but may refuse parallel ones. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private http: HttpClient,
    private o: ChessComApiOptions,
  ) {}

  private get(path: string, headers: Record<string, string> = {}, signal?: Signal): Promise<HttpResponse> {
    const run = this.last.then(() => this.ask(path, headers, signal));
    this.last = run.catch(() => undefined);
    return run;
  }

  private async ask(path: string, headers: Record<string, string>, signal?: Signal): Promise<HttpResponse> {
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted) throw new Stopped();
      const r = await this.http.request('GET', `${CHESSCOM_API}${path}`, { 'User-Agent': this.o.userAgent, ...headers });
      if (r.status === 200 || r.status === 304) return r;
      if (r.status !== 429 || attempt >= RATE_TRIES) throw new ChessComError(r.status);
      await this.pause(this.o.rateWaitMs ?? CHESSCOM_RATE_WAIT_MS, signal);
    }
  }

  /** In steps, so that "Cancel" does not have to wait for the whole pause. */
  private async pause(ms: number, signal?: Signal): Promise<void> {
    const wait = this.o.wait ?? sleep;
    for (let left = ms; left > 0 && !signal?.aborted; left -= 500) await wait(Math.min(500, left));
  }

  /** The username as Chess.com writes it. */
  async player(username: string, signal?: Signal): Promise<string> {
    if (!validName(username)) throw new ChessComNotFound();
    try {
      const r = await this.get(`/player/${username.toLowerCase()}`, {}, signal);
      const p = JSON.parse(await r.text()) as { url?: string; username?: string };
      // "username" is in lower case; the address of the profile keeps the letters as the user wrote them
      const written = p.url?.split('/').pop();
      return written && written.toLowerCase() === username.toLowerCase() ? written : (p.username ?? username);
    } catch (e) {
      if (e instanceof ChessComError && e.status === 404) throw new ChessComNotFound();
      throw e;
    }
  }

  /** The months with games, oldest first, as "YYYY/MM". */
  async months(username: string, signal?: Signal): Promise<string[]> {
    const r = await this.get(`/player/${username.toLowerCase()}/games/archives`, {}, signal);
    const list = (JSON.parse(await r.text()) as { archives?: string[] }).archives ?? [];
    return list.flatMap((url) => /\/(\d{4}\/\d{2})$/.exec(url)?.[1] ?? []).sort();
  }

  /** A month as PGN, or `undefined` when it has not changed since `tag`. */
  async month(username: string, month: string, tag: MonthTag = {}, signal?: Signal): Promise<{ pgn: string; tag: MonthTag } | undefined> {
    const headers: Record<string, string> = {};
    if (tag.etag) headers['If-None-Match'] = tag.etag;
    if (tag.lastModified) headers['If-Modified-Since'] = tag.lastModified;
    const r = await this.get(`/player/${username.toLowerCase()}/games/${month}/pgn`, headers, signal);
    if (r.status === 304) return undefined;
    return { pgn: await r.text(), tag: { etag: r.headers.get('etag') ?? undefined, lastModified: r.headers.get('last-modified') ?? undefined } };
  }
}

const header = (pgn: string, name: string) => new RegExp(`^\\[${name} "([^"]*)"\\]`, 'm').exec(pgn)?.[1];

/**
 * Blitz, rapid and daily games of ordinary chess. The PGN of a month has no "time class", so it is worked out from the
 * time control the way Chess.com does: "1/86400" is daily; otherwise the time plus 40 increments, and under three
 * minutes is bullet. Variants carry a Variant tag, and games from a set-up position a FEN.
 */
export function wantedGame(pgn: string): boolean {
  if (header(pgn, 'Variant') !== undefined || header(pgn, 'FEN') !== undefined) return false;
  const control = header(pgn, 'TimeControl') ?? '';
  if (/^\d+\/\d+$/.test(control)) return true;
  const live = /^(\d+)(?:\+(\d+))?$/.exec(control);
  return live !== null && Number(live[1]) + 40 * Number(live[2] ?? 0) >= 180;
}

/** What tells a game from every other: its address at Chess.com. */
const gameId = (pgn: string) => header(pgn, 'Link') ?? [header(pgn, 'UTCDate'), header(pgn, 'UTCTime'), header(pgn, 'White'), header(pgn, 'Black')].join(' ');
const startedAt = (pgn: string) => `${header(pgn, 'UTCDate') ?? ''} ${header(pgn, 'UTCTime') ?? ''}`;

/** The wanted games of a month, oldest first, without the clock times in the moves. */
export async function monthGames(text: string): Promise<{ id: string; pgn: string }[]> {
  const games: string[] = [];
  for await (const pgn of pgnGames(text)) if (wantedGame(pgn)) games.push(pgn);
  games.sort((a, b) => startedAt(a).localeCompare(startedAt(b)));
  return games.map((pgn) => ({ id: gameId(pgn), pgn: pgn.replace(/ ?\{\[%[^}]*\}/g, '') }));
}

export interface ChessComStore extends ImportStore {
  imports(): Promise<{ id: number }[]>;
  knownGameIds(importId: number, ids: string[]): Promise<Set<string>>;
  addGameIds(importId: number, ids: string[]): Promise<void>;
}

export interface ChessComProgress {
  /** The month being fetched, counted from 1, of `months`. */
  month: number;
  months: number;
  added: number;
}

export interface ChessComSyncOptions {
  api: ChessComApi;
  store: ChessComStore;
  username: string;
  state: ChessComSyncState | undefined;
  saveState(state: ChessComSyncState): Promise<void>;
  catalog?: Catalog;
  now?: () => number;
  signal?: Signal;
  onProgress?: (p: ChessComProgress) => void;
}

const monthOver = (month: string, now: number) => {
  const [y, m] = month.split('/').map(Number) as [number, number];
  return now >= Date.UTC(y, m, 1) + MONTH_GRACE_MS;
};

/** One run. Returns the number of new games; when `signal` turns true it stops quietly with what it has saved. */
export async function syncChessComGames(o: ChessComSyncOptions): Promise<number> {
  const now = o.now ?? Date.now;
  const exists = async (id: number) => (await o.store.imports()).some((i) => i.id === id);
  let added = 0;
  try {
    let state = o.state && o.state.username.toLowerCase() === o.username.toLowerCase() && (await exists(o.state.importId)) ? o.state : undefined;
    const username = state?.username ?? (await o.api.player(o.username, o.signal));
    const months = await o.api.months(username, o.signal);
    if (o.signal?.aborted) return 0;
    if (!state) {
      // finished at once: what has been fetched is searchable, and an app closed half way keeps it
      const importId = await o.store.startImport(collectionName('Chess.com', username), now());
      await o.store.finishImport(importId);
      state = { username, importId, months: {} };
      await o.saveState(state);
    }
    const { importId } = state;
    const todo = months.filter((m) => !state!.months[m]?.done);
    for (const [i, month] of todo.entries()) {
      o.onProgress?.({ month: i + 1, months: todo.length, added });
      const before: ChessComSyncState['months'][string] | undefined = state.months[month];
      const answer = await o.api.month(username, month, before, o.signal);
      if (o.signal?.aborted) return added;
      if (answer) {
        const games = await monthGames(answer.pgn);
        if (!(await exists(importId))) throw new SyncCollectionRemoved();
        const known = await o.store.knownGameIds(importId, games.map((g) => g.id));
        const fresh = games.filter((g) => !known.has(g.id));
        for (let at = 0; at < fresh.length; at += LIBRARY_CHUNK) {
          const part = fresh.slice(at, at + LIBRARY_CHUNK);
          const rows = part.flatMap((g) => {
            const s = summarizeGame(g.pgn, o.catalog);
            return s ? [{ pgn: g.pgn, white: s.white, black: s.black, year: s.year, result: s.result, opening: s.opening, eco: s.eco, positions: s.positions }] : [];
          });
          if (rows.length) await o.store.addGames(importId, rows);
          await o.store.addGameIds(importId, part.map((g) => g.id));
          added += rows.length;
          o.onProgress?.({ month: i + 1, months: todo.length, added });
          await sleep(0);
        }
      }
      // only now, so a month that was cut off is fetched again
      state = { ...state, months: { ...state.months, [month]: { ...(answer?.tag ?? before), done: monthOver(month, now()) } } };
      await o.saveState(state);
    }
    if (!o.signal?.aborted) await o.saveState({ ...state, lastSyncAt: now() });
    return added;
  } catch (e) {
    if (e instanceof Stopped) return added;
    throw e;
  }
}
