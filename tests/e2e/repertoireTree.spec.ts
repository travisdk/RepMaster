import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chooseSide, continueAfterImport, mockNetwork, playLearnLine, expectDialog } from './helpers';

/**
 * Three lines for Black: 3. Bb5 a6 (main), 3. Bc4 Bc5 (a branch of 3. Bb5) and 2. Bc4 Nf6 (a branch of 2. Nf3).
 * The branch under test is 3. Bc4 Bc5: it is opened from the fold beside 2... Nc6, the "3." branch.
 */
const PGN = '1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6';

const DIR = join(process.cwd(), 'docs/screenshots');
mkdirSync(DIR, { recursive: true });
const shot = async (page: Page, name: string) => {
  await page.screenshot({ path: join(DIR, `${name}.png`) });
};

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Imports the PGN for Black from the home page and lands in Learn. */
async function importLines(page: Page) {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
}

/** The opening page of the one opening in the repertoire (as Black). */
async function openOpening(page: Page) {
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-black').getByTestId('opening-card').first().locator('.card-main').click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();
}

/** A move of the tree, by its SAN (the first one on screen). */
const move = (page: Page, san: string) => page.locator(`[data-testid="nt-move"][data-san="${san}"]`).first();

/** The branch that starts with the move of this number ("3." = 3. Bc4), opened if it is folded. */
async function openBranch(page: Page, number: string): Promise<Locator> {
  const branch = page.getByTestId('nt-var').filter({ has: page.locator('.nt-num', { hasText: number }) }).first();
  if ((await branch.getAttribute('data-open')) !== 'true') await branch.getByTestId('nt-fold').click();
  await expect(branch).toHaveAttribute('data-open', 'true');
  return branch;
}

/** The number of moves to practise, as the opening page's Drill button shows it. */
async function drillCount(page: Page): Promise<number> {
  const text = (await page.getByTestId('phase-drill').textContent()) ?? '';
  return Number(/(\d+)/.exec(text)![1]);
}

/** The move the tree has selected. */
const selected = (page: Page) => page.locator('[data-testid="nt-move"][aria-selected="true"]');

test('a click or an arrow key selects a move: the board and the name of the move follow', async ({ page }) => {
  await page.goto('/');
  await importLines(page);
  await page.getByTestId('nav-home').click();
  await openOpening(page);

  // by default the end of the main line is selected: 3. Bb5 a6
  await expect(page.getByTestId('tree-name')).toContainText('3. Bb5 a6');
  await expect(selected(page)).toHaveAttribute('data-san', 'a6');
  const boardAtEnd = await page.getByTestId('opening-board').getAttribute('data-fen');

  await move(page, 'Nf3').click();
  await expect(selected(page)).toHaveAttribute('data-san', 'Nf3');
  await expect(page.getByTestId('tree-name')).toContainText('2. Nf3');
  expect(await page.getByTestId('opening-board').getAttribute('data-fen')).not.toBe(boardAtEnd);

  // the arrow keys walk the line: right goes on, left goes back, down goes to the branch beside the move
  await page.keyboard.press('ArrowRight');
  await expect(selected(page)).toHaveAttribute('data-san', 'Nc6');
  await page.keyboard.press('ArrowLeft');
  await expect(selected(page)).toHaveAttribute('data-san', 'Nf3');
  await page.keyboard.press('ArrowDown');
  await expect(selected(page)).toHaveAttribute('data-san', 'Bc4');
  await expect(page.getByTestId('tree-name')).toContainText('2. Bc4');
  await page.keyboard.press('ArrowUp');
  await expect(selected(page)).toHaveAttribute('data-san', 'Nf3');
});

test('"Analyse" and "Play on from here" are under "More", once each, and start from the selected move', async ({ page }) => {
  await page.goto('/');
  await importLines(page);
  await page.getByTestId('nav-home').click();
  await openOpening(page);

  await move(page, 'Nf3').click();
  const fen = await page.getByTestId('opening-board').getAttribute('data-fen');
  await page.getByTestId('tree-more').click();
  // one of each on the page: they are items of the menu only
  await expect(page.getByTestId('analyse-position')).toHaveCount(1);
  await expect(page.getByTestId('play-from-here')).toHaveCount(1);
  await page.getByTestId('analyse-position').click();
  await expect(page.getByTestId('analysis-board')).toHaveAttribute('data-fen', fen!);
});

test('the set-aside branch leaves Drill and Learn, taking it back brings its status back', async ({ page }) => {
  await page.goto('/');
  await importLines(page);
  await playLearnLine(page, 'black'); // line 1, 3. Bb5 a6
  await page.getByTestId('learn-next').click();
  await playLearnLine(page, 'black'); // line 2, 3. Bc4 Bc5: its card for Bc5 is new
  await page.getByTestId('nav-home').click();

  await openOpening(page);
  const branch = await openBranch(page, '3.');
  await branch.getByTestId('nt-move').first().click(); // 3. Bc4, the branch
  await expect(move(page, 'Bc5')).toHaveAttribute('data-status', 'new');
  const drillBefore = await drillCount(page);

  await page.getByTestId('tree-park').click();
  await expect(move(page, 'Bc5')).toHaveAttribute('data-status', 'parked');
  expect(await drillCount(page)).toBe(drillBefore - 1); // the Bc5 card is not counted any more

  // Learn does not ask the branch; the tree there shows it as set aside
  await page.getByTestId('phase-learn').click();
  // the branch 3. Bc4 is folded in Learn too: open it to see its moves
  const learnBranch = page.getByTestId('learn-tree-moves').getByTestId('nt-var').filter({ has: page.locator('.nt-num', { hasText: '3.' }) }).first();
  await learnBranch.getByTestId('nt-fold').click();
  await expect(learnBranch.locator('[data-san="Bc5"]')).toHaveAttribute('data-status', 'parked');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-black').getByTestId('opening-card').first().locator('.card-main').click();

  // taking it back: the status is what it was, and Drill counts it again
  const again = await openBranch(page, '3.');
  await again.getByTestId('nt-move').first().click();
  await page.getByTestId('tree-restore').click();
  await expect(move(page, 'Bc5')).toHaveAttribute('data-status', 'new');
  expect(await drillCount(page)).toBe(drillBefore);
});

test('"Delete branch" says how many moves and lines go, and removes them once confirmed', async ({ page }) => {
  await page.goto('/');
  await importLines(page);
  await playLearnLine(page, 'black');
  await page.getByTestId('nav-home').click();
  await openOpening(page);
  const branch = await openBranch(page, '3.');
  await branch.getByTestId('nt-move').first().click();

  await page.getByTestId('tree-delete').click();
  await expectDialog(page, 'tree-delete-ask');
  await expect(page.getByTestId('tree-delete-ask')).toContainText('Delete the branch from 3. Bc4? 2 moves and 1 line will be gone.');
  await page.getByTestId('tree-delete-no').click();
  await expect(move(page, 'Bc5')).toHaveCount(1);

  await page.getByTestId('tree-delete').click();
  await expectDialog(page, 'tree-delete-ask');
  await page.getByTestId('tree-delete-yes').click();
  await expect(move(page, 'Bc5')).toHaveCount(0);
  await expect(page.getByTestId('tree-bar')).toBeVisible();
});

test('"Train this branch" asks only the moves of the branch, and Drill shows no move that is still to find', async ({ page }) => {
  await page.goto('/');
  await importLines(page);
  // learn all three lines, so every move has a card
  for (let line = 1; line <= 3; line++) {
    await playLearnLine(page, 'black');
    await page.getByTestId('learn-next').click();
  }
  await expect(page.getByTestId('phase-drill')).toBeVisible();
  await page.getByTestId('nav-home').click();
  await openOpening(page);
  const branch = await openBranch(page, '3.');
  await branch.getByTestId('nt-move').first().click();

  await page.getByTestId('tree-train').click();
  // the line 3. Bc4 Bc5 has three of Black's moves: e5, Nc6 and Bc5
  await expect(page.getByTestId('drill-progress')).toContainText('of 3');
  const prompt = page.getByTestId('drill-prompt');
  await expect(prompt).toHaveAttribute('data-phase', 'ask', { timeout: 15_000 });
  expect(await prompt.getAttribute('data-expected')).toBe('e5');
  // the moves played so far are shown; the move to find is not
  await expect(page.getByTestId('drill-played')).toContainText('1. e4');
  await expect(page.getByTestId('drill-played')).not.toContainText('e5');
});

test('a long tree scrolls inside its own box at 1180 x 800, and the actions of the selected move stay in the window', async ({ page }) => {
  const LONG =
    '1. e4 e5 2. Nf3 (2. Bc4 Nf6) (2. d4 exd4) (2. f4 exf4) (2. Nc3 Nf6) (2. Qh5 Nc6) (2. Bc4 Bc5) 2... Nc6 3. Bb5 (3. Bc4 Bc5) (3. d4 exd4) (3. Nc3 Nf6) (3. Bb5 a6) 3... a6 4. Ba4 (4. Bxc6 dxc6) 4... Nf6';
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(LONG);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-black').getByTestId('opening-card').first().locator('.card-main').click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();

  // open every branch: the tree is now longer than the window
  const closed = page.locator('[data-testid="nt-var"][data-open="false"] [data-testid="nt-fold"]');
  for (let guard = 0; guard < 30 && (await closed.count()) > 0; guard++) await closed.first().click();
  const tree = page.getByTestId('notation-tree');
  const [scrollH, clientH] = await tree.evaluate((el) => [el.scrollHeight, el.clientHeight]);
  expect(scrollH).toBeGreaterThan(clientH); // it scrolls by itself, instead of making the page long
  // the clicks above may have moved the page a little to reach a "+" (the page is taller than the window): start from the top
  await page.evaluate(() => window.scrollTo(0, 0));
  const bar = (await page.getByTestId('tree-bar').boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(800);
  // selecting the last move of the tree scrolls the tree's own box to it, and never the page (the click is made in the
  // page, so that the test does not scroll anything by itself)
  await tree.getByTestId('nt-move').last().evaluate((el) => (el as HTMLElement).click());
  await expect.poll(() => tree.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator('[data-testid="notation-tree"] [aria-selected="true"]')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('1180 x 800 and 390 x 844: the tree and its actions fit, with no sideways scrolling', async ({ page }) => {
  await page.goto('/');
  await importLines(page);
  await page.getByTestId('nav-home').click();
  await page.setViewportSize({ width: 1180, height: 800 });
  await openOpening(page);

  // the board and the tree with the actions of the selected move are all in the window at once, without scrolling
  const inWindow = async (testId: string) => {
    const box = (await page.getByTestId(testId).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(800);
  };
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await inWindow('opening-board');
  await inWindow('notation-tree');
  await inWindow('tree-bar');
  // the buttons are one row of ordinary height, not four big blocks
  const learn = (await page.getByTestId('phase-learn').boundingBox())!;
  expect(learn.height).toBeLessThan(70);

  const branch = await openBranch(page, '3.');
  await branch.getByTestId('nt-move').first().click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();
  await shot(page, '56-opening-tree-1180');

  await page.setViewportSize({ width: 390, height: 844 });
  // the board is drawn again for the narrower column a moment after the resize: wait for the layout to settle
  const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await expect.poll(noSideways).toBe(true);
  await page.getByTestId('opening-tree').scrollIntoViewIfNeeded();
  await shot(page, '57-opening-tree-390');
  const bar = (await page.getByTestId('tree-bar').boundingBox())!;
  expect(bar.x).toBeGreaterThanOrEqual(0);
  expect(bar.x + bar.width).toBeLessThanOrEqual(390 + 1);
  expect(await noSideways()).toBe(true);

  await page.getByTestId('tree-park').click();
  await expect(move(page, 'Bc5')).toHaveAttribute('data-status', 'parked');
  await page.getByTestId('parked-section').locator('summary').click();
  await expect.poll(noSideways).toBe(true);
  await shot(page, '58-opening-parked-390');
});
