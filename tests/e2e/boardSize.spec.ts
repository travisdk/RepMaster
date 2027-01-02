import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

/** A tablet lying down (Galaxy Tab: 1207 x 676 CSS pixels): the board is large, and what works it is on screen. */
const TABLET = { width: 1207, height: 676 };
const MIN_BOARD = 420;

test.use({ viewport: TABLET, hasTouch: true });
test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

async function expectLargeBoard(page: Page, board: string, controls: string[], min = MIN_BOARD) {
  await expect(page.getByTestId(board)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => (await page.getByTestId(board).boundingBox())!.width, { message: `width of ${board}` }).toBeGreaterThanOrEqual(min);
  for (const id of [board, ...controls]) await expect(page.getByTestId(id).first()).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({ path: `test-results/board-size-${board}.png` });
}

test('Learn, the opening page, Analysis and Play on a tablet', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6');
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expectLargeBoard(page, 'learn-board', ['learn-actions']);

  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').first().locator('.card-main').click();
  await expectLargeBoard(page, 'opening-board', ['tree-bar']);

  await page.getByTestId('nav-analysis').click();
  await expectLargeBoard(page, 'analysis-board', ['engine-toggle', 'an-back', 'an-forward']);

  await page.getByTestId('nav-play').click();
  await page.getByTestId('play-level').fill('2');
  await page.getByTestId('play-clock').selectOption('1');
  await page.getByTestId('play-start').click();
  await expectLargeBoard(page, 'play-board', ['clock-me', 'clock-opponent', 'play-actions']); // the clocks stand beside the board
});
