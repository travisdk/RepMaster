import { beforeEach, describe, expect, it } from 'vitest';
import { CHESSCOM_SYNC_KEY, ChessComApi, ChessComError, ChessComNotFound, monthGames, syncChessComGames, wantedGame } from '../../src/core/chessCom';
import type { ChessComSyncState } from '../../src/core/chessCom';
import { positionKey } from '../../src/core/explorer';
import { userColorIn } from '../../src/core/gameSource';
import type { HttpClient } from '../../src/core/lichess';
import { Repos } from '../../src/data/repositories';
import { memoryDb } from './nodeDriver';

const NOW = Date.UTC(2026, 2, 15);
let repos: Repos;
beforeEach(async () => {
  repos = new Repos(await memoryDb());
});

const pgn = (n: number, control = '180+2', extra = '') =>
  `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "Me"]\n[Black "Other ${n}"]\n[Result "1-0"]\n[UTCDate "2026.01.0${n}"]\n[UTCTime "10:00:00"]\n[TimeControl "${control}"]\n[Link "https://www.chess.com/game/live/${n}"]\n${extra}\n1. d4 {[%clk 0:03:00]} 1... d5 {[%clk 0:02:59]} 2. Bf4 {[%clk 0:02:58]} 1-0\n`;

interface Call {
  url: string;
  headers: Record<string, string>;
}
type Answer = { status?: number; body?: string; headers?: Record<string, string> };

/** Chess.com as the client sees it. Also counts how many requests are open at once. */
function fakeHttp(answer: (path: string, headers: Record<string, string>) => Answer) {
  const calls: Call[] = [];
  const open = { now: 0, most: 0 };
  const http: HttpClient = {
    async request(_method, url, headers = {}) {
      calls.push({ url, headers });
      open.most = Math.max(open.most, ++open.now);
      await new Promise((r) => setTimeout(r, 1));
      open.now--;
      const a = answer(url.replace('https://api.chess.com/pub', ''), headers);
      return { status: a.status ?? 200, headers: new Headers(a.headers), text: async () => a.body ?? '' };
    },
  };
  return { http, calls, open };
}

/** A user "Me" with games in two finished months and the current one; a month with its ETag answers 304. */
function site(months: Record<string, string>) {
  return fakeHttp((path, headers) => {
    if (path === '/player/me') return { body: '{"url":"https://www.chess.com/member/Me","username":"me"}' };
    if (path === '/player/me/games/archives') return { body: JSON.stringify({ archives: Object.keys(months).map((m) => `https://api.chess.com/pub/player/me/games/${m}`) }) };
    const month = /games\/(\d{4}\/\d{2})\/pgn$/.exec(path)?.[1];
    if (!month || months[month] === undefined) return { status: 404 };
    const etag = `"${months[month]!.length}"`;
    return headers['If-None-Match'] === etag ? { status: 304 } : { body: months[month], headers: { etag, 'last-modified': 'Sun, 01 Mar 2026 00:00:00 GMT' } };
  });
}

const client = (http: HttpClient, waits: number[] = []) => new ChessComApi(http, { userAgent: 'RepMaster/test (+https://example.org)', wait: async (ms) => void waits.push(ms), rateWaitMs: 1000 });
const state = async () => (await repos.settings.getRaw(CHESSCOM_SYNC_KEY)) as ChessComSyncState | undefined;
const run = async (api: ChessComApi, more: Partial<Parameters<typeof syncChessComGames>[0]> = {}) =>
  syncChessComGames({ api, store: repos.library, username: 'me', state: await state(), saveState: (s) => repos.settings.setRaw(CHESSCOM_SYNC_KEY, s), now: () => NOW, ...more });

describe('the games of a month', () => {
  it('keeps blitz, rapid and daily, and drops bullet and variants', () => {
    for (const control of ['180', '180+2', '60+3', '600', '900+10', '1/86400']) expect(wantedGame(pgn(1, control)), control).toBe(true);
    for (const control of ['60', '120+1', '30', '-']) expect(wantedGame(pgn(1, control)), control).toBe(false);
    expect(wantedGame(pgn(1, '600', '[Variant "Chess960"]\n'))).toBe(false);
    expect(wantedGame(pgn(1, '600', '[SetUp "1"]\n[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n'))).toBe(false);
  });

  it('reads them oldest first, with their own id and without the clock times', async () => {
    const games = await monthGames(`${pgn(2)}\n${pgn(3, '60')}\n${pgn(1)}`);
    expect(games.map((g) => g.id)).toEqual(['https://www.chess.com/game/live/1', 'https://www.chess.com/game/live/2']);
    expect(games[0]!.pgn).toContain('1. d4 1... d5 2. Bf4 1-0');
  });
});

describe('fetching the user\'s Chess.com games', () => {
  const months = () => ({ '2026/01': pgn(1) + '\n' + pgn(2, '60'), '2026/02': pgn(3), '2026/03': pgn(4) });

  it('fetches every month into "Chess.com: <name>", searchable by position, with the source', async () => {
    const s = site(months());
    const seen: number[] = [];
    expect(await run(client(s.http), { onProgress: (p) => seen.push(p.month) })).toBe(3);
    expect(s.calls.map((c) => c.url.replace('https://api.chess.com/pub/player/', ''))).toEqual(['me', 'me/games/archives', 'me/games/2026/01/pgn', 'me/games/2026/02/pgn', 'me/games/2026/03/pgn']);
    expect(s.calls.every((c) => c.headers['User-Agent'] === 'RepMaster/test (+https://example.org)')).toBe(true);
    expect(await repos.library.imports()).toMatchObject([{ name: 'Chess.com: Me', games: 3 }]);
    const found = await repos.library.gamesAtPosition(positionKey('rnbqkbnr/ppp1pppp/8/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq - 1 2'));
    expect(found.map((g) => g.source)).toEqual(['Chess.com', 'Chess.com', 'Chess.com']);
    expect([...new Set(seen)]).toEqual([1, 2, 3]);
    expect(userColorIn('Chess.com: Me', 'me', 'Other')).toBe('white');
  });

  it('next time asks only for the current month and new ones, and an unchanged month is answered with 304', async () => {
    const data: Record<string, string> = months();
    const s = site(data);
    const api = client(s.http);
    await run(api);
    s.calls.length = 0;
    expect(await run(api)).toBe(0);
    expect(s.calls.map((c) => c.url.split('/player/')[1])).toEqual(['me/games/archives', 'me/games/2026/03/pgn']);
    expect(s.calls[1]!.headers).toMatchObject({ 'If-None-Match': `"${data['2026/03']!.length}"`, 'If-Modified-Since': 'Sun, 01 Mar 2026 00:00:00 GMT' });
    // a new game in the current month: only that one is added
    data['2026/03'] += `\n${pgn(5)}`;
    expect(await run(api)).toBe(1);
    expect((await repos.library.imports())[0]!.games).toBe(4);
  });

  it('cancelled half way, it keeps what it has and continues from there', async () => {
    const s = site(months());
    const signal = { aborted: false };
    await run(client(s.http), { signal, onProgress: (p) => (signal.aborted = p.month === 2) });
    expect(Object.keys((await state())!.months)).toEqual(['2026/01']);
    s.calls.length = 0;
    await run(client(s.http));
    expect(s.calls.map((c) => c.url.split('/games/')[1])).toEqual(['archives', '2026/02/pgn', '2026/03/pgn']);
  });

  it('an unknown username is told apart, and no collection is made', async () => {
    const s = fakeHttp(() => ({ status: 404 }));
    await expect(run(client(s.http), { username: 'nobody' })).rejects.toBeInstanceOf(ChessComNotFound);
    await expect(run(client(s.http), { username: '../x' })).rejects.toBeInstanceOf(ChessComNotFound);
    expect(s.calls).toHaveLength(1);
    expect(await repos.library.imports()).toEqual([]);
  });

  it('after a 429 waits and tries again, and gives up after three tries', async () => {
    let refused = 1;
    const s = fakeHttp(() => (refused-- > 0 ? { status: 429 } : { body: '{"archives":[]}' }));
    const waits: number[] = [];
    expect(await client(s.http, waits).months('me')).toEqual([]);
    expect(s.calls).toHaveLength(2);
    expect(waits.reduce((a, b) => a + b, 0)).toBe(1000);
    refused = 9;
    s.calls.length = 0;
    await expect(client(s.http).months('me')).rejects.toEqual(new ChessComError(429));
    expect(s.calls).toHaveLength(3);
  });

  it('never has two requests open at once', async () => {
    const s = site(months());
    const api = client(s.http);
    await Promise.all([api.months('me'), api.month('me', '2026/01'), api.player('me'), api.month('me', '2026/02')]);
    expect(s.calls).toHaveLength(4);
    expect(s.open.most).toBe(1);
  });
});
