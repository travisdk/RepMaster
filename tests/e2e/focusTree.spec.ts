import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork, playExpected, playLearnLine } from './helpers';

/**
 * Black's repertoire with side branches at three places, and a long main line (the Chigorin Ruy Lopez) so that the tree
 * is taller than its box:  1...c5 (a branch of 1...e5), 2.Bc4 Nf6 (of 2.Nf3) and 3.Bc4 Bc5 (of 3.Bb5).
 */
const PGN =
  '1. e4 e5 (1... c5 2. Nf3 d6 (2... Nc6 3. d4 cxd4)) 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 13. Nf1 Bf8 14. Ng3 g6 15. a4 c5 16. d5 c4 17. Bg5 h6 18. Be3 Nc5';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

async function openOpening(page: Page) {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-black').getByTestId('opening-card').first().locator('.card-main').click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();
}

const move = (page: Page, san: string) => page.locator(`[data-testid="nt-move"][data-san="${san}"]`).first();
/** The side branch whose first move has this number and SAN, e.g. ("1…", "c5"). */
const branch = (page: Page, num: string, san: string) => {
  // the branch's own first move: directly in it, or in the wrapper that holds a move and its "⋯" button
  const first = `:scope > [data-testid="nt-move"][data-san="${san}"], :scope > .nt-with-menu > [data-testid="nt-move"][data-san="${san}"]`;
  const number = ':scope > [data-testid="nt-move"] > .nt-num, :scope > .nt-with-menu > [data-testid="nt-move"] > .nt-num';
  return page.getByTestId('nt-var').filter({ has: page.locator(first) }).filter({ has: page.locator(number, { hasText: num }) }).first();
};
const selectedSan = (page: Page) => page.locator('[data-testid="nt-move"][aria-selected="true"]').getAttribute('data-san');

test('only the way to the current move is open: every other branch is one short row with "+", its first move, its lines and its status', async ({ page }) => {
  await openOpening(page);
  const vars = page.getByTestId('nt-var');
  await expect(vars).toHaveCount(3);
  for (const v of await vars.all()) await expect(v).toHaveAttribute('data-open', 'false');
  // "+ 1…c5 (2)": two lines go through it
  const c5 = branch(page, '1…', 'c5');
  await expect(c5.getByTestId('nt-fold')).toHaveText('+');
  await expect(c5).toContainText('1…c5');
  await expect(c5.getByTestId('nt-count')).toHaveText('(2)');
  await expect(branch(page, '2.', 'Bc4')).toContainText('(1)');
  // the status of the branch is on the row: nothing learned yet
  await expect(c5.getByTestId('nt-branch-status')).toHaveAttribute('data-status', 'new');
  // the moves below a folded branch are not on screen
  await expect(c5.getByTestId('nt-move')).toHaveCount(1);
});

test('"+" opens a branch and shows "−"; what the reader opened stays open, what opened by itself closes again', async ({ page }) => {
  await openOpening(page);
  const c5 = branch(page, '1…', 'c5');
  await c5.getByTestId('nt-fold').click();
  await expect(c5).toHaveAttribute('data-open', 'true');
  await expect(c5.getByTestId('nt-fold').first()).toHaveText('−');
  await expect(c5.getByTestId('nt-move')).not.toHaveCount(1);

  // moving the current move into a closed branch opens it by itself: 1...e5, then Down goes to the branch 1...c5's sibling
  await c5.getByTestId('nt-fold').first().click(); // folded again by the reader
  await expect(c5).toHaveAttribute('data-open', 'false');
  await move(page, 'e5').click();
  await page.keyboard.press('ArrowDown');
  expect(await selectedSan(page)).toBe('c5');
  await expect(c5).toHaveAttribute('data-open', 'true');
  await expect(c5.getByTestId('nt-fold').first()).toBeDisabled(); // the way to the current move stays open
  // and when the current move leaves, it folds again, because the reader never opened it
  await move(page, 'a6').click();
  await expect(c5).toHaveAttribute('data-open', 'false');

  // a branch the reader opened stays open while the current move goes elsewhere
  await c5.getByTestId('nt-fold').first().click();
  await move(page, 'Nc5').click();
  await expect(c5).toHaveAttribute('data-open', 'true');
});

test('"Collapse all" and "Expand all": collapsing keeps the way to the current move open', async ({ page }) => {
  await openOpening(page);
  await page.getByTestId('tree-expand-all').click();
  for (const v of await page.getByTestId('nt-var').all()) await expect(v).toHaveAttribute('data-open', 'true');
  // the current move is 1...c5's line: collapse everything else
  const inside = branch(page, '1…', 'c5').getByTestId('nt-move').nth(1); // 2. Nf3
  await inside.click();
  await page.getByTestId('tree-collapse-all').click();
  await expect(branch(page, '1…', 'c5')).toHaveAttribute('data-open', 'true');
  await expect(branch(page, '2.', 'Bc4')).toHaveAttribute('data-open', 'false');
  await expect(branch(page, '3.', 'Bc4')).toHaveAttribute('data-open', 'false');
});

test('a folded branch is marked by its status, and dimmed when it is set aside', async ({ page }) => {
  await openOpening(page);
  // into the branch with the keys: it opens by itself, and folds again when the current move leaves it
  await move(page, 'Bb5').click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  expect(await selectedSan(page)).toBe('Bc5');
  await page.getByTestId('tree-park').click();
  await move(page, 'a6').click();
  const row = branch(page, '3.', 'Bc4');
  await expect(row).toHaveAttribute('data-open', 'false');
  await expect(row.getByTestId('nt-branch-status')).toHaveAttribute('data-status', 'parked');
  await expect(row).toHaveClass(/parked/);
  expect(await row.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.8);
});

test('the current move is scrolled to the middle of the tree\'s own box, and the page itself does not scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 640 });
  await openOpening(page);
  await page.getByTestId('tree-expand-all').click();
  const tree = page.getByTestId('notation-tree');
  await move(page, 'e5').click();
  const scrollY = await page.evaluate(() => window.scrollY);
  // walk down the line with the keys: the tree follows
  for (let i = 0; i < 16; i++) await page.keyboard.press('ArrowRight'); // to the middle of the line: a move near the end cannot be centred
  const centred = async () =>
    page.evaluate(() => {
      const box = document.querySelector('[data-testid="notation-tree"]')!;
      const el = box.querySelector('[aria-selected="true"]')!;
      const b = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return { scrolled: box.scrollTop, off: Math.abs(r.top + r.height / 2 - (b.top + b.height / 2)), inside: r.top >= b.top - 1 && r.bottom <= b.bottom + 1 };
    });
  await expect.poll(async () => (await centred()).scrolled).toBeGreaterThan(0);
  // the smooth scroll has settled when the move stays where it is
  await expect.poll(async () => (await centred()).off, { timeout: 5_000 }).toBeLessThan(20);
  expect((await centred()).inside).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  const box = (await tree.boundingBox())!;
  expect(box.height).toBeLessThan(500); // a box of its own, not the whole length of the tree
});

test('Learn: the tree panel follows the lesson, and the move being played is always in an open branch', async ({ page }) => {
  await openOpening(page);
  await page.getByTestId('phase-learn').click();
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  // the panel is open on a wide window; the branches are folded
  await expect(page.getByTestId('learn-tree')).toHaveAttribute('data-open', 'true');
  const tree = page.getByTestId('learn-tree-moves');
  for (const v of await tree.getByTestId('nt-var').all()) await expect(v).toHaveAttribute('data-open', 'false');
  await expect(page.getByTestId('learn-tree').getByTestId('tree-expand-all')).toBeVisible();
  // the lesson of the first line moves the mark along the main line; nothing the mark sits in is folded
  for (let i = 0; i < 3; i++) {
    await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
    await playExpected(page, 'black');
    const hidden = await page.evaluate(() => {
      const sel = document.querySelector('[data-testid="learn-tree-moves"] [aria-selected="true"]');
      return !sel || [...document.querySelectorAll('[data-testid="learn-tree-moves"] [data-testid="nt-var"]')].some((v) => v.contains(sel) && v.getAttribute('data-open') !== 'true');
    });
    expect(hidden).toBe(false);
  }
});

test('Learn: no empty white box under the comment while the move list has no moves yet', async ({ page }) => {
  // as White the lesson starts with my own first move: nothing has been played yet
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. e4 e5 2. Nf3 Nc6');
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
  const list = page.getByTestId('learn-moves');
  // the list is there to be measured, but it shows nothing
  expect((await list.boundingBox())!.height).toBeLessThan(2);
  expect(await list.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px');
  // once there are moves, it is a box with them
  await playExpected(page, 'white');
  await expect(list).toContainText('e4');
  expect((await list.boundingBox())!.height).toBeGreaterThan(30);
});


// ---------------------------------------------------------------- "You are in" in Learn, the focus view with many lines, and a long line in Learn

const shot = (page: Page, name: string) => page.screenshot({ path: `docs/screenshots/${name}.png` });
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function importAs(page: Page, pgn: string, side: 'white' | 'black') {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(pgn);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, side);
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
}

test('Learn: "Starting position" before the first move, and the name of the opening after the first moves', async ({ page }) => {
  await importAs(page, '1. e4 e5 2. Nf3 Nc6 3. Bc4', 'white');
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
  const box = page.getByTestId('you-are-in');
  await expect(box).toHaveAttribute('data-where', 'start');
  await expect(box).toContainText('Starting position');
  await expect(box.locator('.eco')).toHaveCount(0);
  await page.setViewportSize({ width: 1180, height: 800 });
  await shot(page, '69-learn-start-1180');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => noSideways(page)).toBe(true);
  await shot(page, '70-learn-start-390');
  await page.setViewportSize({ width: 1180, height: 800 });

  await playExpected(page, 'white'); // 1. e4
  await expect(box).toHaveAttribute('data-where', 'known');
  await expect(box).toContainText("King's Pawn");
  await expect(box.locator('.eco')).toHaveText(/^[A-E]\d\d$/);
});

test('Learn: a line beyond the catalog shows the last known name and the move it belongs to', async ({ page }) => {
  await importAs(page, '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. h4 h5 5. a4 a5', 'white');
  await playLearnLine(page, 'white');
  const box = page.getByTestId('you-are-in');
  await expect(box).toHaveAttribute('data-where', 'earlier');
  await expect(box.getByTestId('named-after')).toHaveText(/^· after \d+\.(\.\.)?\S+$/);
  await expect(box.locator('.name')).not.toHaveText('Not a named opening');
  await expect(box.locator('.eco')).toHaveText(/^[A-E]\d\d$/);
});

/** Eleven lines for Black: side branches at the first moves and further in. */
const MANY =
  '1. e4 e5 (1... c5 2. Nf3 d6 (2... Nc6) (2... e6)) (1... e6 2. d4 d5 (2... c5)) (1... c6 2. d4 d5 (2... Nf6)) 2. Nf3 (2. Bc4 Nf6) (2. Nc3 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6';

test('the opening page with eleven lines: only the way to the selected move is open; "+" stays open; the arrow keys into a closed branch open it', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await importAs(page, MANY, 'black');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-black').getByTestId('opening-card').first().locator('.card-main').click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();

  const vars = page.getByTestId('nt-var');
  expect(await vars.count()).toBeGreaterThanOrEqual(6); // the folded rows of the side branches at the first moves (eleven lines in all)
  // only the way to the selected move (the end of the main line) is open: that is no side branch at all
  for (const v of await vars.all()) await expect(v).toHaveAttribute('data-open', 'false');
  await shot(page, '65-opening-focus-1180');

  // a branch opened with "+" stays open when another move is selected
  const c5 = branch(page, '1…', 'c5');
  await c5.getByTestId('nt-fold').first().click();
  await expect(c5).toHaveAttribute('data-open', 'true');
  await move(page, 'a6').click();
  await expect(c5).toHaveAttribute('data-open', 'true');

  // the arrow keys into a closed branch open it: from 1...e5, Down goes through 1...c5 to 1...e6
  const e6 = branch(page, '1…', 'e6');
  await expect(e6).toHaveAttribute('data-open', 'false');
  await move(page, 'e5').click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await selectedSan(page)).toBe('e6');
  await expect(e6).toHaveAttribute('data-open', 'true');
  await expect(branch(page, '1…', 'c6')).toHaveAttribute('data-open', 'false');
  // the smooth scroll has brought the selected move into the tree's box before the picture is taken
  await expect
    .poll(() =>
      page.evaluate(() => {
        const box = document.querySelector('[data-testid="notation-tree"]')!.getBoundingClientRect();
        const r = document.querySelector('[data-testid="notation-tree"] [aria-selected="true"]')!.getBoundingClientRect();
        return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
      }),
    )
    .toBe(true);
  await shot(page, '66-opening-focus-after-keys-1180');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => noSideways(page)).toBe(true);
  await page.getByTestId('opening-tree').scrollIntoViewIfNeeded();
  await shot(page, '67-opening-focus-390');
});

/** The Chigorin Ruy Lopez for White: 18 moves of mine, 36 half-moves, so the line is long. */
const LONG =
  '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 13. Nf1 Bf8 14. Ng3 g6 15. a4 c5 16. d5 c4 17. Bg5 h6 18. Be3 Nc5';

test('Learn: the current move is in view in the tree panel after every move, deep in a long line, and the action line never cuts the tree', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await importAs(page, LONG, 'white');
  const visible = () =>
    page.evaluate(() => {
      const box = document.querySelector('[data-testid="learn-tree-moves"]');
      const sel = box?.querySelector('[aria-selected="true"]');
      const bar = document.querySelector('.action-line');
      if (!box || !sel || !bar) return false;
      const b = box.getBoundingClientRect();
      const r = sel.getBoundingClientRect();
      const a = bar.getBoundingClientRect();
      return r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && b.bottom <= a.top + 1 && r.top >= 0 && r.bottom <= window.innerHeight;
    });
  const prompt = page.getByTestId('learn-prompt');
  for (let i = 0; i < 17; i++) {
    await expect(prompt).toHaveAttribute('data-phase', 'waiting');
    if (i > 0) await expect.poll(visible, { message: `the current move is in view after my move ${i}` }).toBe(true);
    if (i === 9) await shot(page, '68-learn-focus-1180');
    await playExpected(page, 'white');
  }
  // the page itself did not scroll: the board stays where it is
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('Learn at 390 x 844: the tree is in view and not under the action line, with no sideways scrolling', async ({ page }) => {
  await importAs(page, LONG, 'white');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => noSideways(page)).toBe(true);
  // the whole board lies above the action line at the bottom of the window, also in a wide font; nothing has to be scrolled
  // before a square can be clicked
  await expect
    .poll(() =>
      page.evaluate(() => {
        const board = document.querySelector('[data-testid="learn-board"]')!.getBoundingClientRect();
        return board.bottom <= document.querySelector('.action-line')!.getBoundingClientRect().top && window.scrollY === 0;
      }),
    )
    .toBe(true);
  for (let i = 0; i < 8; i++) await playExpected(page, 'white');
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
  const panel = page.getByTestId('learn-tree');
  if ((await panel.getAttribute('data-open')) !== 'true') await page.getByTestId('learn-tree-toggle').click();
  await panel.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const covered = () =>
    page.evaluate(() => {
      const sel = document.querySelector('[data-testid="learn-tree-moves"] [aria-selected="true"]');
      const bar = document.querySelector('.action-line');
      if (!sel || !bar) return true;
      const r = sel.getBoundingClientRect();
      return r.bottom > bar.getBoundingClientRect().top || r.top < 0;
    });
  await expect.poll(covered).toBe(false);
  expect(await noSideways(page)).toBe(true);
  await shot(page, '71-learn-focus-390');
});
