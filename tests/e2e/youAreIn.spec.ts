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

test('"You are in": the starting position, then a known opening, then the last known one with the move it belongs to', async ({ page }) => {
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

  // beyond the named positions: the last known name stays, with the move where it belongs
  for (const [from, to] of [['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['f1', 'c4'], ['f8', 'c5'], ['h2', 'h4'], ['h7', 'h5'], ['a2', 'a4'], ['a7', 'a5']] as const) await play(page, from, to);
  await expect(box).toHaveAttribute('data-where', 'earlier');
  await expect(box.getByTestId('named-after')).toHaveText(/^· after \d+\.(\.\.)?\S+$/);
  await expect(box).not.toContainText('out of book');
  await expect(box.locator('.name')).not.toHaveText('Not a named opening');
  await expect(box.locator('.eco')).toHaveText(/^[A-E]\d\d$/);

  // back to the start of the line
  await page.keyboard.press('Home');
  await expect(box).toHaveAttribute('data-where', 'start');
});

test('a move past the last named position: "after 2.Bf4" on the line of the name, and as one piece on a narrow window', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  const box = page.getByTestId('you-are-in');
  for (const [from, to] of [['d2', 'd4'], ['d7', 'd5'], ['c1', 'f4']] as const) await play(page, from, to);
  // the position has its own name: nothing is added
  await expect(box).toHaveAttribute('data-where', 'known');
  await expect(box.getByTestId('named-after')).toHaveCount(0);
  await play(page, 'b8', 'c6');
  const after = box.getByTestId('named-after');
  await expect(after).toHaveText('· after 2.Bf4');
  // one piece: it never breaks in the middle
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => after.evaluate((el) => el.getClientRects().length)).toBe(1);
  await page.screenshot({ path: 'test-results/you-are-in-390.png' });
});
