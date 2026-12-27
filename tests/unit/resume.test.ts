import { describe, expect, it } from 'vitest';
import { CHESSCOM_SYNC_KEY, ChessComApi, syncChessComGames } from '../../src/core/chessCom';
import type { ChessComSyncState } from '../../src/core/chessCom';
import { Indexer } from '../../src/core/indexer';
import { LichessApi, OfflineError } from '../../src/core/lichess';
import type { HttpClient } from '../../src/core/lichess';
import { AppLife, Interrupted, resumableHttp, resumably, retriedSync, SYNC_RETRY_MS } from '../../src/core/resume';
import { Repos } from '../../src/data/repositories';
import { CARO_STUDY_PGN } from '../fixtures/pgn';
import { realCatalog } from './helpers';
import { MemoryIndexStore, res } from './mocks';
import { memoryDb } from './nodeDriver';

const soon = async () => undefined;
const tick = () => new Promise<void>((r) => setTimeout(r, 5));

/** A network that the test can cut: the app goes away in the middle of a request, which fails. */
function phone(answer: (url: string) => { status: number; body: string }) {
  const life = new AppLife();
  const asked: string[] = [];
  const open = { now: 0, most: 0 };
  let cutAt: string | undefined;
  const raw: HttpClient = {
    async request(_method, url) {
      asked.push(url);
      open.most = Math.max(open.most, ++open.now);
      await tick();
      open.now--;
      if (cutAt && url.includes(cutAt)) {
        cutAt = undefined;
        life.hide();
        throw new OfflineError('cut');
      }
      const a = answer(url);
      return res(a.status, a.body);
    },
  };
  const comeBack = async () => {
    while (!life.away) await tick();
    life.show();
  };
  return { life, raw, asked, open, cut: (part: string) => (cutAt = part), comeBack };
}

const game = (n: number) =>
  `[Event "Live Chess"]\n[White "Me"]\n[Black "Other ${n}"]\n[Result "1-0"]\n[UTCDate "2026.01.0${n}"]\n[UTCTime "10:00:00"]\n[TimeControl "600"]\n[Link "https://www.chess.com/game/live/${n}"]\n\n1. d4 d5 2. Bf4 1-0\n`;
const chessCom = () =>
  phone((url) => {
    if (url.endsWith('/player/me')) return { status: 200, body: '{"username":"me"}' };
    if (url.endsWith('/archives')) return { status: 200, body: JSON.stringify({ archives: ['x/2026/01', 'x/2026/02', 'x/2026/03'] }) };
    return { status: 200, body: game(Number(/2026\/0(\d)/.exec(url)![1])) };
  });

describe('a request cut off by the app being away', () => {
  it('is made once more when the app is back, never two at a time', async () => {
    const p = phone(() => ({ status: 200, body: 'ok' }));
    const http = resumableHttp(p.raw, p.life, soon);
    p.cut('x');
    const answer = http.request('GET', 'x');
    await p.comeBack();
    expect(await (await answer).text()).toBe('ok');
    expect(p.asked).toEqual(['x', 'x']);
    expect(p.open.most).toBe(1);
  });

  it('is not repeated when the app was never away', async () => {
    let n = 0;
    const http = resumableHttp({ request: async () => Promise.reject(new OfflineError(++n)) }, new AppLife(), soon);
    await expect(http.request('GET', 'x')).rejects.toThrow(OfflineError);
    expect(n).toBe(1);
  });

  it('is given up and made again when it hangs after the app came back', async () => {
    const life = new AppLife();
    const signals: AbortSignal[] = [];
    const http = resumableHttp(
      {
        request: (_m, _u, _h, _b, signal) => {
          signals.push(signal!);
          return signals.length === 1 ? new Promise(() => undefined) : Promise.resolve(res(200, 'ok'));
        },
      },
      life,
      soon,
      10,
    );
    const answer = http.request('GET', 'x');
    life.hide();
    life.show();
    expect(await (await answer).text()).toBe('ok');
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
  });
});

describe('work that goes on where it was', () => {
  it('a fetch of games cut off half way ends with every game once', async () => {
    const repos = new Repos(await memoryDb());
    const p = chessCom();
    // the request and its one retry both fail: the work itself has to wait and run again
    const api = new ChessComApi(p.raw, { userAgent: 'test' });
    const pauses: boolean[] = [];
    p.cut('2026/02');
    const done = resumably(
      p.life,
      { aborted: false },
      async () => {
        await syncChessComGames({
          api,
          store: repos.library,
          username: 'me',
          state: (await repos.settings.getRaw(CHESSCOM_SYNC_KEY)) as ChessComSyncState | undefined,
          saveState: (s) => repos.settings.setRaw(CHESSCOM_SYNC_KEY, s),
          now: () => Date.UTC(2026, 2, 15),
        });
      },
      (paused) => pauses.push(paused),
      soon,
    );
    await p.comeBack();
    await done;
    expect(pauses).toEqual([true, false]);
    expect(await repos.library.imports()).toMatchObject([{ games: 3 }]);
    // January was done before the cut, and is not asked for again
    expect(p.asked.filter((u) => u.includes('2026/01'))).toHaveLength(1);
    expect(p.asked.filter((u) => u.includes('2026/02'))).toHaveLength(2);
  });

  it('indexing cut off half way goes on with the studies that are left', async () => {
    const list = ['AAAAAAAA', 'BBBBBBBB'].map((id, i) => `{"id":"${id}","name":"${id}","createdAt":1,"updatedAt":${10 - i}}`).join('\n');
    const p = phone((url) => ({ status: 200, body: url.includes('/by/') ? list : CARO_STUDY_PGN }));
    const store = new MemoryIndexStore();
    const run = () => new Indexer(new LichessApi(resumableHttp(p.raw, p.life, soon)), store, realCatalog(), { sleep: soon }).runAll(['someone']);
    p.cut('BBBBBBBB');
    const done = run();
    await p.comeBack();
    await done;
    expect([...store.studies.values()].map((s) => [s.id, s.state, s.attempts])).toEqual([
      ['AAAAAAAA', 'ready', 0],
      ['BBBBBBBB', 'ready', 0],
    ]);
    expect(p.asked.filter((u) => u.includes('AAAAAAAA'))).toHaveLength(1);
    expect(store.chapters.get('BBBBBBBB')).toHaveLength(3);
  });
});

describe('a sync the user started', () => {
  async function cutSync(away: number) {
    const life = new AppLife();
    let clock = 0;
    let runs = 0;
    const done = retriedSync(
      life,
      async () => {
        if (++runs === 1) {
          life.hide();
          throw new Error('cut');
        }
      },
      () => undefined,
      () => clock,
      soon,
    );
    await tick();
    clock = away;
    life.show();
    return { done, runs: () => runs };
  }

  it('is tried once more when the app is back within two minutes', async () => {
    const s = await cutSync(SYNC_RETRY_MS - 1000);
    await s.done;
    expect(s.runs()).toBe(2);
  });

  it('is left for the user when the app was away longer', async () => {
    const s = await cutSync(SYNC_RETRY_MS + 1000);
    await expect(s.done).rejects.toThrow(Interrupted);
    expect(s.runs()).toBe(1);
  });
});
