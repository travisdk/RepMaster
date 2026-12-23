import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockEngine, mockNetwork, playExpected, playLearnLine, playMove } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  await mockEngine(page, { byFen: {} });
});

const rows = (page: Page) => page.getByTestId('captured-row');

async function analyse(page: Page, from: string, to: string) {
  const n = await page.getByTestId('an-move').count();
  await playMove(page, 'analysis-board', from, to);
  await expect(page.getByTestId('an-move')).toHaveCount(n + 1);
}

/** The first row lies above the board and the last below it. */
async function expectRowsAround(page: Page, boardId: string) {
  const board = (await page.getByTestId(boardId).boundingBox())!;
  const top = (await rows(page).first().boundingBox())!;
  const bottom = (await rows(page).last().boundingBox())!;
  expect(top.y + top.height).toBeLessThanOrEqual(board.y + 1);
  expect(bottom.y).toBeGreaterThanOrEqual(board.y + board.height - 1);
}

// polled: the top bar fits its menu to a new width a frame after the window has changed
const noSidewaysScroll = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

test('captured pieces in Analysis: rows and the difference, swapped by flipping, gone when switched off', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  await expect(rows(page)).toHaveCount(2);
  const boardBefore = (await page.getByTestId('analysis-board').boundingBox())!;
  await expect(page.getByTestId('captured-ahead')).toHaveCount(0);

  await analyse(page, 'e2', 'e4');
  await analyse(page, 'd7', 'd5');
  await analyse(page, 'e4', 'd5');
  const white = page.locator('[data-testid="captured-row"][data-side="white"]');
  await expect(white.locator('piece.pawn.black')).toHaveCount(1);
  await expect(white.getByTestId('captured-ahead')).toHaveText('+1');
  await expect(white).toContainText('White has captured: 1 pawn. White is 1 ahead.');
  await expect(rows(page).last()).toHaveAttribute('data-side', 'white');
  // the rows keep their height, so the board has not moved
  expect((await page.getByTestId('analysis-board').boundingBox())!.y).toBe(boardBefore.y);
  await expectRowsAround(page, 'analysis-board');

  await analyse(page, 'g8', 'f6');
  await analyse(page, 'b1', 'c3');
  await analyse(page, 'f6', 'd5');
  await analyse(page, 'c3', 'd5');
  await analyse(page, 'd8', 'd5');
  await expect(white.locator('piece')).toHaveCount(2);
  await expect(page.getByTestId('captured-ahead')).toHaveCount(0);
  await analyse(page, 'd2', 'd4');
  await analyse(page, 'd5', 'a2');
  await analyse(page, 'a1', 'a2');
  await expect(white.getByTestId('captured-ahead')).toHaveText('+8');
  await page.screenshot({ path: 'docs/screenshots/74-captured-analysis-1180.png' });

  await page.getByTestId('flip-board').click();
  await expect(rows(page).first()).toHaveAttribute('data-side', 'white');
  await expect(rows(page).last()).toHaveAttribute('data-side', 'black');

  await page.setViewportSize({ width: 390, height: 844 });
  await noSidewaysScroll(page);
  await expectRowsAround(page, 'analysis-board');
  await page.screenshot({ path: 'docs/screenshots/75-captured-analysis-390.png' });

  await page.setViewportSize({ width: 1180, height: 800 });
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('captured-setting')).toBeChecked();
  await page.getByTestId('captured-setting').uncheck();
  await page.getByTestId('nav-analysis').click();
  await expect(page.getByTestId('analysis-board')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test('captured pieces are beside the board in Learn, Drill and Play', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. e4 d5 2. exd5 Qxd5 3. Nc3');
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);

  await expect(rows(page)).toHaveCount(2);
  await playExpected(page);
  await playExpected(page);
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-expected', 'b1c3', { timeout: 15_000 });
  await expect(rows(page).locator('piece.pawn')).toHaveCount(2);
  await expectRowsAround(page, 'learn-board');
  const settled = () => expect(page.locator('[data-testid="learn-board"] piece.anim, [data-testid="learn-board"] piece.fading')).toHaveCount(0);
  await settled();
  await page.screenshot({ path: 'docs/screenshots/76-captured-learn-1180.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await noSidewaysScroll(page);
  await page.screenshot({ path: 'docs/screenshots/77-captured-learn-390.png' });

  await page.setViewportSize({ width: 1180, height: 800 });
  await playLearnLine(page); // Drill has something to ask once a line is learned
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-white').locator('button, a').filter({ hasText: /Scandinavian|King/ }).first().click();
  await page.getByTestId('phase-drill').click();
  await expect(page.getByTestId('drill-board')).toBeVisible();
  await expect(rows(page)).toHaveCount(2);

  await page.getByTestId('nav-play').click();
  await page.getByTestId('play-start').click();
  await expect(page.getByTestId('play-board')).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
});
