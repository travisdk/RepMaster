import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockNetwork, playMove } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

async function play(page: Page, from: string, to: string) {
  const n = await page.getByTestId('an-move').count();
  await playMove(page, 'analysis-board', from, to);
  await expect(page.getByTestId('an-move')).toHaveCount(n + 1);
}

test('"You are in": the starting position, then a known opening, then the last known one with "out of book"', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  const box = page.getByTestId('you-are-in');

  // no move yet: "Starting position", and no ECO code
  await expect(box).toContainText('Starting position');
  await expect(box).toHaveAttribute('data-where', 'start');
  await expect(box.locator('.eco')).toHaveCount(0);
  await expect(box).not.toContainText('Beyond the known openings');

  // a known opening: its name and ECO code
  await play(page, 'e2', 'e4');
  await expect(box).toHaveAttribute('data-where', 'known');
  await expect(box).toContainText("King's Pawn");
  await expect(box.locator('.eco')).toHaveText(/^[A-E]\d\d$/);

  // out of the catalog: the last known name stays, with "out of book"
  for (const [from, to] of [['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['f8', 'c5'], ['h2', 'h4'], ['h7', 'h5'], ['a2', 'a4'], ['a7', 'a5']] as const) await play(page, from, to);
  await expect(box).toHaveAttribute('data-where', 'out-of-book');
  await expect(box).toContainText('out of book');
  await expect(box.locator('.name')).not.toHaveText('Not a named opening');
  await expect(box.locator('.eco')).toHaveText(/^[A-E]\d\d$/);

  // back to the start of the line
  await page.keyboard.press('Home');
  await expect(box).toHaveAttribute('data-where', 'start');
});
