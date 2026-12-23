import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockExplorerTable, mockNetwork, playLearnLine, playMove, SAN_SQUARES } from './helpers';
import { MASTERS_E4_JSON, OWN_PGN_FILE } from '../fixtures/masters';

/** On a laptop and a full HD window the board and what works it are all on screen, without scrolling. */
const SIZES = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
];
const RUY = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/**
 * Waits until every one of these lies wholly inside the window, below the top bar, with nothing over it, and the page does
 * not scroll sideways. What fails is named with where it lies.
 */
async function expectFits(page: Page, ...ids: string[]) {
  for (const id of ids) await expect(page.getByTestId(id).first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() =>
      page.evaluate((list) => {
        const bar = document.querySelector('.topbar')!.getBoundingClientRect().bottom;
        const vw = document.documentElement.clientWidth;
        const vh = window.innerHeight;
        const wrong: string[] = [];
        if (document.documentElement.scrollWidth > vw) wrong.push(`sideways scrolling: ${document.documentElement.scrollWidth} > ${vw}`);
        for (const id of list) {
          const el = document.querySelector(`[data-testid="${id}"]`);
          if (!el) {
            wrong.push(`${id}: not there`);
            continue;
          }
          const r = el.getBoundingClientRect();
          const where = `${id}: ${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)} in ${vw} x ${vh}`;
          if (r.top < bar - 1 || r.left < -1 || r.right > vw + 1 || r.bottom > vh + 1) wrong.push(where);
          // nothing lies over its corners (an action line, a panel)
          else if (![[0.1, 0.1], [0.9, 0.9], [0.5, 0.5]].every(([x, y]) => el.contains(document.elementFromPoint(r.left + r.width * x!, r.top + r.height * y!)))) {
            const over = document.elementFromPoint(r.left + r.width * 0.9, r.top + r.height * 0.9);
            wrong.push(`covered ${where} (at the lower right corner: ${over?.tagName} ${over?.className})`);
          }
        }
        return wrong;
      }, ids),
    )
    .toEqual([]);
}

async function atEachSize(page: Page, check: (size: string) => Promise<void>) {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await check(`${size.width}`);
  }
}

async function addLines(page: Page, pgn: string, side: 'white' | 'black') {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(pgn);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, side);
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
}

const shot = (page: Page, name: string) => page.screenshot({ path: `docs/screenshots/${name}.png` });

test('Learn and Drill: the board and the action line', async ({ page }) => {
  await addLines(page, RUY, 'white');
  await atEachSize(page, async (w) => {
    await expectFits(page, 'learn-board', 'learn-actions');
    await shot(page, `85-fit-learn-${w}`);
  });
  await playLearnLine(page, 'white');
  await page.getByTestId('nav-home').click();
  await page.getByTestId('train-now').click();
  await expect(page.getByTestId('drill-prompt')).toHaveAttribute('data-phase', 'ask', { timeout: 15_000 });
  await atEachSize(page, () => expectFits(page, 'drill-board', 'drill-actions'));
});

test('the opening page: the board, the toolbar and the start of the tree', async ({ page }) => {
  await addLines(page, RUY, 'white');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').first().locator('.card-main').click();
  await atEachSize(page, async (w) => {
    await expectFits(page, 'opening-board', 'tree-bar', 'notation-tree');
    await shot(page, `87-fit-opening-${w}`);
  });
});

test('Tactics: the board and "Show solution"', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('featured').getByText('Caro-Kann Defense', { exact: true }).click();
  await page.getByTestId('color-white').click();
  await page.getByTestId('tactics-btn').click();
  await atEachSize(page, () => expectFits(page, 'puzzle-board', 'puzzle-solution'));
});

test('Analysis: the board, the best moves and the arrows through the moves', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  await atEachSize(page, () => expectFits(page, 'analysis-board', 'engine-toggle', 'an-back', 'an-forward'));
});

test('Play, with clocks, and the replay of the game from My games', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-play').click();
  await page.getByTestId('play-level').fill('2');
  await page.getByTestId('play-clock').selectOption('1');
  await page.getByTestId('play-start').click();
  await expect(page.getByTestId('play-status')).toHaveAttribute('data-phase', 'mine', { timeout: 30_000 });
  await atEachSize(page, () => expectFits(page, 'play-board', 'clock-me', 'clock-opponent', 'play-actions'));
  const [from, to] = SAN_SQUARES.e4!;
  await playMove(page, 'play-board', from, to);
  await expect(page.getByTestId('game-moves').locator('.mv').first()).toBeVisible();
  await page.getByTestId('play-resign').click();
  await page.getByTestId('play-resign-yes').click();
  await page.getByTestId('play-new').click();
  await page.getByTestId('games-open').click();
  await page.getByTestId('game-open').click();
  await atEachSize(page, () => expectFits(page, 'view-board', 'view-first', 'view-prev', 'view-next', 'view-last'));
});

test('the replay of a master game: the way back is in the head, no "You play", the controls are on screen', async ({ page }) => {
  await mockExplorerTable(page, () => MASTERS_E4_JSON);
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  await page.getByTestId('an-masters').click();
  await page.getByTestId('masters-login-btn').click();
  await page.getByTestId('master-open').first().click();
  // signed in for the first time, the app asks about the user's own games; on a phone the question lies over the controls until answered
  await page.getByTestId('sync-no').click();
  await expect(page.getByTestId('sync-prompt')).toHaveCount(0);
  await atEachSize(page, async (w) => {
    await expectFits(page, 'view-board', 'view-first', 'view-prev', 'view-next', 'view-last', 'master-back');
    await shot(page, `86-fit-replay-${w}`);
  });
  await expect(page.getByTestId('color-badge')).toHaveCount(0);
  // the way back is part of the page head, not a row of its own above the page
  await expect(page.locator('main.page > .page-head').getByTestId('master-back')).toBeVisible();

  // on a phone the controls are reached by scrolling, and nothing lies over the board
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('view-next').scrollIntoViewIfNeeded();
  await page.getByTestId('view-next').click({ trial: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  // what does not fit beside the title is under "More"
  await page.getByTestId('page-more').click();
  await expect(page.getByTestId('view-copy')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tree-menu')).toHaveCount(0);
});

test('the replay of a game from a PGN collection: no "You play", the controls are on screen', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-kind-collection').click();
  await page.getByTestId('library-file').setInputFiles({ name: 'club.pgn', mimeType: 'application/x-chess-pgn', buffer: Buffer.from(OWN_PGN_FILE) });
  await page.getByTestId('library-see').click();
  await page.getByTestId('library-player').fill('Hansen');
  await page.getByTestId('library-search-go').click();
  await page.getByTestId('library-game').first().click();
  await atEachSize(page, () => expectFits(page, 'view-board', 'view-first', 'view-prev', 'view-next', 'view-last'));
  await expect(page.getByTestId('color-badge')).toHaveCount(0);
});
