import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { positionKey } from '../../src/core/repertoireChoice';
import { treeFromPgn } from '../../src/core/pgn';
import { chooseSide, continueAfterImport, mockEngine, mockNetwork, expectDialog } from './helpers';

const ACCELERATED = '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 *';
const HYPER = '1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Bg7 *';

/** The position after some moves, as the scripted evaluations are keyed. */
const after = (moves: string) => positionKey(treeFromPgn(`${moves} *`, 'black')!.nodes.at(-1)!.fen);

/** Where the user's games go wrong: the better move before, and what it costs after (for White, to move). */
const SCRIPT = {
  byFen: {
    [after('1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4')]: { cp: 0, pv: ['f8g7'] },
    [after('1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Nf6')]: { cp: 200, pv: ['b1c3'] },
    [after('1. e4 c5 2. Nf3 Nc6 3. d4')]: { cp: 0, pv: ['e7e6'] },
    [after('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4')]: { cp: 150, pv: ['f3d4'] },
    [after('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3')]: { cp: 0, pv: ['f8g7'] },
    [after('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3 Nf6')]: { cp: 400, pv: ['d4c6'] },
    [after('1. d4 f5 2. c4')]: { cp: 0, pv: ['g8f6'] },
    [after('1. d4 f5 2. c4 g5')]: { cp: 350, pv: ['c1g5'] },
  },
  fallbackCp: 0,
};

const GAMES = [
  '1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Nf6',
  '1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Nf6',
  '1. e4 c5 2. c3 d5',
  '1. e4 c5 2. c3 d5',
  '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3 Nf6',
  '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6',
  '1. d4 f5 2. c4 g5',
  '1. d4 f5 2. c4 g5',
  '1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Bg7',
];

/** The games the user (Black) won; the rest were lost. Not so many losses that a move does badly by the score alone. */
const WON = [2, 8];

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  await mockEngine(page, SCRIPT);
});

type Z = {
  __repmaster: {
    repos: {
      library: { startImport(n: string, now: number): Promise<number>; addGames(id: number, g: unknown[]): Promise<void>; finishImport(id: number): Promise<void> };
      db: { select(sql: string): Promise<unknown[]> };
    };
  };
};
const rows = <T>(page: Page, sql: string) => page.evaluate((q) => (window as unknown as Z).__repmaster.repos.db.select(q), sql) as Promise<T[]>;

/** The two Dragons as sub-openings of one group, and the user's games from Lichess. */
async function setUp(page: Page) {
  await page.goto('/');
  for (const [i, pgn] of [ACCELERATED, HYPER].entries()) {
    await page.getByTestId('nav-add').click();
    await page.getByTestId('add-input').fill(pgn);
    await expect(page.getByTestId('add-preview')).toBeVisible();
    await chooseSide(page, 'black');
    await page.getByTestId('add-confirm').click();
    if (i === 0) await continueAfterImport(page);
    else {
      await page.getByTestId('dup-merge').check();
      await page.getByTestId('conflict-sub').check();
      await page.getByTestId('dup-confirm').click();
      await page.getByTestId('merge-receipt-continue').click();
    }
    await expect(page.getByTestId('learn-board')).toBeVisible();
  }
  await page.evaluate(async ({ games, won }) => {
    const { library } = (window as unknown as Z).__repmaster.repos;
    const id = await library.startImport('Lichess: me', Date.now());
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
    await library.addGames(
      id,
      games.map((moves, i) => ({ pgn: `[Date "${today}"]\n\n${moves} *`, white: 'them', black: 'me', year: new Date().getFullYear(), result: won.includes(i) ? '0-1' : '1-0', opening: '', positions: [] })),
    );
    await library.finishImport(id);
  }, { games: GAMES, won: WON });
}

async function openPage(page: Page) {
  await page.getByTestId('nav-games').click();
  await page.getByTestId('games-mistakes').click();
  await page.getByTestId('mistakes-color').selectOption('black');
}

/** Screenshots at the desktop and the phone size, light and dark. */
async function shots(page: Page, name: string, show?: string) {
  const size = page.viewportSize()!;
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    for (const [width, height] of [[1920, 1080], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      if (show) await page.getByTestId(show).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: `docs/screenshots/${name}-${theme}-${width}.png` });
    }
  }
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));
  await page.setViewportSize(size);
}

test('games are analysed; each kind of finding has its action, and the opening page marks them', async ({ page }) => {
  await setUp(page);
  await openPage(page);
  await expect(page.getByTestId('mistakes-size')).toContainText('9 games');
  await shots(page, '99-mistakes-choice');
  await page.getByTestId('mistakes-start').click();

  await expect(page.getByTestId('mistakes-report')).toBeVisible();
  for (const kind of ['forgot', 'weak', 'gap', 'short', 'other']) await expect(page.getByTestId(`sec-${kind}`).getByTestId('finding')).toHaveCount(1);
  await expect(page.getByTestId('sec-forgot').getByTestId('finding-opening')).toContainText('Hyperaccelerated');
  await expect(page.getByTestId('sec-forgot').getByTestId('finding-game')).toHaveCount(2);
  await shots(page, '99-mistakes-report', 'mistakes-summary');

  // "Fix it in my repertoire": the better move is chosen, the old one set aside
  await page.getByTestId('sec-weak').getByTestId('finding-fix').click();
  await expectDialog(page, 'fix-dialog');
  await page.getByTestId('fix-apply').click();
  await expect(page.getByTestId('fix-done')).toContainText('e6');
  await page.getByTestId('dialog-cancel').click();
  const second = () => rows<{ san: string; main: number }>(page, `SELECT n.san, n.main FROM move_node n JOIN move_node p ON p.user_opening_id = n.user_opening_id AND p.idx = n.parent_idx WHERE p.san = 'd4' AND p.ply = 5 AND n.fen_before LIKE 'r1bqkbnr/pp1ppppp/2n5/%' ORDER BY n.san`);
  await expect.poll(second).toEqual([
    { san: 'cxd4', main: 0 },
    { san: 'e6', main: 1 },
  ]);

  // "Train this position": a card in the right sub-opening, and only that is asked
  await page.getByTestId('sec-forgot').getByTestId('finding-train').click();
  await expect(page.getByTestId('drill-prompt')).toBeVisible();
  await expect(page.getByTestId('drill-progress')).toHaveText('0 of 1');
  const cards = await rows<{ name: string; san: string }>(page, `SELECT o.name, n.san FROM review_card c JOIN user_opening o ON o.id = c.user_opening_id JOIN move_node n ON n.user_opening_id = c.user_opening_id AND n.idx = c.node_idx WHERE n.san = 'Bg7'`);
  expect(cards).toEqual([{ name: 'Sicilian Defense: Hyperaccelerated Dragon', san: 'Bg7' }]);

  // the opening's page marks the move and offers the same
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('sub-toggle').click();
  await page.locator('.sub-cards').getByRole('button', { name: 'Sicilian Defense: Hyperaccelerated Dragon' }).click();
  await expect(page.getByTestId('tree-flag').first()).toBeVisible();
  await page.locator('[data-testid="nt-move"][data-san="Bg7"]').first().click();
  await expect(page.getByTestId('tree-findings').getByTestId('finding-train')).toBeVisible();
  await page.getByTestId('nt-menu').click();
  await expect(page.getByTestId('menu-mistake-train')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="nt-move"][data-san="Nxd4"]').first().click();
  await expect(page.getByTestId('met-line')).toHaveText('Met in 3 games, score 33 %, you left the repertoire 2 times here.');
  await page.locator('[data-testid="nt-move"][data-san="Bg7"]').first().click();
  await shots(page, '99-mistakes-opening', 'tree-findings');

  // "Find my repeated mistakes in this opening" chooses it and its colour
  await page.getByTestId('find-mistakes').click();
  await expect(page.getByTestId('mistakes-color')).toHaveValue('black');
  await expect(page.getByTestId('mistakes-opening')).toHaveValue(/^o:\d+$/);
});

test('the analysis can be stopped and continued', async ({ page }) => {
  // each position waits until the test lets it through
  await page.addInitScript(() => {
    const w = window as unknown as { __REPMASTER_TEST__: { engineMock: (fen: string) => unknown }; __waiting: (() => void)[] };
    const answer = w.__REPMASTER_TEST__.engineMock;
    w.__waiting = [];
    w.__REPMASTER_TEST__.engineMock = (fen) => new Promise((done) => w.__waiting.push(() => done(answer(fen))));
  });
  const letThrough = () => page.evaluate(() => (window as unknown as { __waiting: (() => void)[] }).__waiting.shift()?.());
  const waiting = () => page.evaluate(() => (window as unknown as { __waiting: unknown[] }).__waiting.length);
  const kept = async () => (await rows<{ n: number }>(page, 'SELECT COUNT(*) AS n FROM position_eval'))[0]!.n;

  await setUp(page);
  await openPage(page);
  await page.getByTestId('mistakes-start').click();
  for (let i = 1; i <= 2; i++) {
    await expect.poll(waiting).toBe(1);
    await letThrough();
    await expect.poll(kept).toBe(i);
  }
  await page.getByTestId('mistakes-stop').click();
  await expect(page.getByTestId('mistakes-stopped')).toBeVisible();
  await letThrough(); // the search that was under way is not kept
  expect(await kept()).toBe(2);

  // leaving the page stops it too
  await page.getByTestId('mistakes-start').click();
  await expect.poll(waiting).toBe(1);
  await page.getByTestId('nav-repertoire').click();
  await letThrough();
  await openPage(page);
  await expect(page.getByTestId('mistakes-stopped')).toBeVisible();
  expect(await kept()).toBe(2);

  await page.getByTestId('mistakes-start').click();
  await expect(async () => {
    await letThrough();
    await expect(page.getByTestId('mistakes-report')).toBeVisible({ timeout: 100 });
  }).toPass();
});
