import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chooseSide, continueAfterImport, mockNetwork, playExpected } from './helpers';

/**
 * Three lines for Black: 3. Bb5 a6 (main), 3. Bc4 Bc5 (a branch of 3. Bb5) and 2. Bc4 Nf6 (a branch of 2. Nf3).
 * Learn shows the whole repertoire as a tree: the move being played is marked, and a click opens the line through a move.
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

/** Imports the PGN for Black from the home page and lands in Learn, on the first line. */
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

/** The move the tree in Learn has marked. */
const marked = (page: Page) => page.getByTestId('learn-tree-moves').locator('[aria-selected="true"]');

/** Position and size of an element, to see that it did not move. */
const boxOf = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

test('Learn shows the whole repertoire: the move being played is marked, a click opens the line through a move', async ({ page }) => {
  await importLines(page);
  await page.setViewportSize({ width: 1180, height: 800 });
  await expect(page.getByTestId('learn-tree')).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('learn-tree-moves')).toBeVisible();

  // after every move the tree marks the move the lesson is at: it is the current move of the move list. The opponent
  // answers a moment after Black's move, so this is compared where the lesson waits for Black, not right after the move.
  const prompt = page.getByTestId('learn-prompt');
  const current = page.locator('[data-testid="learn-move"][data-current="true"]');
  for (const [i, san] of ['e4', 'Nf3'].entries()) {
    await expect(prompt).toHaveAttribute('data-phase', 'waiting', { timeout: 15_000 });
    await expect(current).toContainText(san);
    await expect(marked(page)).toHaveAttribute('data-san', san);
    if (i === 0) await playExpected(page, 'black');
  }
  // the panel is under the move list, and the action line floats over the bottom: bring it to the middle of the window
  await page.getByTestId('learn-tree').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '59-learn-tree-1180');

  // the branch 2. Bc4 is folded in the tree: open it and click its move; Learn opens that line
  const branch = page.getByTestId('nt-var').filter({ has: page.locator('.nt-num', { hasText: '2.' }) }).first();
  await branch.getByTestId('nt-fold').click();
  await branch.getByTestId('nt-move').first().click();
  await expect(page.getByText('Line 3 of 3')).toBeVisible();
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting', { timeout: 15_000 });
});

test('390 x 844: the tree opens under the board, fits the width, and the board stays where it is', async ({ page }) => {
  await importLines(page);
  // the top bar hides its items in "More" on a narrow window, so the opening is reached from the repertoire at full width first
  await page.getByTestId('nav-repertoire').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('rep-black').getByTestId('opening-card').first().locator('.card-main').click();
  await page.getByTestId('phase-learn').click();
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  await expect(page.getByTestId('learn-tree')).toBeVisible();

  const boardBefore = await boxOf(page, 'learn-board');
  // open it if it is folded (it may still be open from the wide window it was shown in)
  if ((await page.getByTestId('learn-tree').getAttribute('data-open')) !== 'true') await page.getByTestId('learn-tree-toggle').click();
  await expect(page.getByTestId('learn-tree-moves')).toBeVisible();
  const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await expect.poll(noSideways).toBe(true);

  const boardAfter = await boxOf(page, 'learn-board');
  expect(boardAfter.y).toBeCloseTo(boardBefore.y, 0);
  expect(boardAfter.height).toBeCloseTo(boardBefore.height, 0);
  await page.getByTestId('learn-tree').scrollIntoViewIfNeeded();
  await shot(page, '60-learn-tree-390');
});
