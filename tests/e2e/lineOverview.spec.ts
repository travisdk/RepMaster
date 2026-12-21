import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chooseSide, continueAfterImport, mockNetwork, playLearnLine } from './helpers';

/**
 * Three lines for Black: 3. Bb5 a6 (main), 3. Bc4 Bc5 (a variation of 3. Bb5) and 2. Bc4 Nf6 (a variation of 2. Nf3).
 * In the list, the lines show only the moves that set them apart from the line before them.
 */
const PGN = '1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6';

const DIR = join(process.cwd(), 'docs/screenshots');
mkdirSync(DIR, { recursive: true });
// SHOTS=name1,name2 (set by pnpm test:visual) saves only those screenshots; the flow still runs through.
const only = process.env.SHOTS ? new Set(process.env.SHOTS.split(',').map((s) => s.trim())) : undefined;
const shot = async (page: Page, name: string) => {
  if (only && !only.has(name)) return;
  await page.screenshot({ path: join(DIR, `${name}.png`) });
};

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Imports the PGN for Black from the home page (the page must be open already) and lands in Learn. */
async function importLine(page: Page) {
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
}

/** Position and size of an element, to see that it did not move. */
const boxOf = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

test('the add screen says how many lines each chapter gives', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await expect(page.getByTestId('chapter-lines')).toHaveText(' · 3 lines');
  await shot(page, '42-add-line-count');
});

test('Learn lists every line with the moves that set it apart; a click opens that line', async ({ page }) => {
  await page.goto('/');
  await importLine(page);
  await page.setViewportSize({ width: 1180, height: 800 });

  const toggle = page.getByTestId('learn-lines-toggle');
  await expect(toggle).toHaveText('All lines (3)');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('line-overview')).toHaveCount(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const rows = page.getByTestId('line-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('3. Bb5 a6');
  await expect(rows.nth(1)).toContainText('3. Bc4 Bc5');
  await expect(rows.nth(2)).toContainText('2. Bc4 Nf6');
  await expect(rows.nth(0)).toHaveAttribute('data-status', 'current');
  await expect(rows.nth(1)).toHaveAttribute('data-status', 'new');
  await expect(rows.nth(2)).toHaveAttribute('data-status', 'new');
  await shot(page, '40-learn-line-overview');

  // a click opens line 3 from where it leaves line 2, the same way "Next line" does, and closes the list
  await rows.nth(2).click();
  await expect(page.getByTestId('line-overview')).toHaveCount(0);
  await expect(page.getByText('Line 3 of 3')).toBeVisible();
  // 1. e4 e5 are the shared beginning, already gone through; 2. Bc4 is White's move, which the app plays; Black is to play
  await expect(page.getByTestId('learn-move')).toHaveCount(3);
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
});

test('a learned line is marked; Escape closes the list; opening it moves neither the board nor the action line', async ({ page }) => {
  await page.goto('/');
  await importLine(page);
  await playLearnLine(page, 'black'); // line 1 is learned

  const boardBefore = await boxOf(page, 'learn-board');
  const actionsBefore = await boxOf(page, 'learn-actions');
  await page.getByTestId('learn-lines-toggle').click();
  const rows = page.getByTestId('line-row');
  await expect(rows.nth(0)).toHaveAttribute('data-status', 'learned');
  await expect(rows.nth(0)).toContainText('✓');
  // the open line stays the one just learned; the next one is still new
  await expect(rows.nth(1)).toHaveAttribute('data-status', 'new');

  const boardAfter = await boxOf(page, 'learn-board');
  const actionsAfter = await boxOf(page, 'learn-actions');
  for (const [a, b] of [
    [boardBefore, boardAfter],
    [actionsBefore, actionsAfter],
  ] as const) {
    expect(b.x).toBeCloseTo(a.x, 0);
    expect(b.y).toBeCloseTo(a.y, 0);
    expect(b.height).toBeCloseTo(a.height, 0);
  }

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('line-overview')).toHaveCount(0);
  await expect(page.getByTestId('learn-board')).toBeVisible(); // the lesson itself stayed open
});

test('390 x 844: the list fits the width without sideways scrolling, and the board stays where it is', async ({ page }) => {
  await page.goto('/');
  await importLine(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('learn-lines-toggle')).toBeVisible();

  const boardBefore = await boxOf(page, 'learn-board');
  await page.getByTestId('learn-lines-toggle').click();
  const list = page.getByTestId('line-overview');
  await expect(list).toBeVisible();
  await expect(page.getByTestId('line-row')).toHaveCount(3);

  const box = (await list.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390 + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const boardAfter = await boxOf(page, 'learn-board');
  expect(boardAfter.y).toBeCloseTo(boardBefore.y, 0);
  expect(boardAfter.height).toBeCloseTo(boardBefore.height, 0);
  await shot(page, '41-learn-line-overview-mobile');
});
