import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockNetwork } from './helpers';

const LINES = ['e4 e5', 'e4 c5', 'e4 e6', 'e4 c6', 'e4 d5', 'e4 d6', 'e4 g6', 'd4 d5', 'd4 Nf6', 'd4 f5', 'd4 e6', 'c4 e5', 'c4 c5', 'Nf3 d5'];
const study = (count: number) =>
  LINES.slice(0, count)
    .map((line, i) => {
      const [a, b] = line.split(' ');
      const orientation = i % 2 ? '[Orientation "black"]\n' : '';
      return `[Event "Study: ${i + 1}"]\n[StudyName "Many chapters"]\n[ChapterName "Chapter ${i + 1}"]\n${orientation}\n1. ${a} ${b} *\n`;
    })
    .join('\n');

async function open(page: Page, count: number) {
  await mockNetwork(page);
  await page.route('**/lichess.org/api/study/DDDDDDDD.pgn*', (r) => r.fulfill({ status: 200, body: study(count), headers: { 'access-control-allow-origin': '*', 'content-type': 'application/x-chess-pgn' } }));
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('https://lichess.org/study/DDDDDDDD');
  await expect(page.getByTestId('add-preview')).toBeVisible();
}

test('14 chapters: one choice for all, adjusted for one, and none selected', async ({ page }) => {
  await open(page, 14);
  const rows = page.getByTestId('chapter-row');
  const sides = page.getByTestId('row-side');
  const confirm = page.getByTestId('add-confirm');
  await expect(rows).toHaveCount(14);
  await expect(page.locator('.chapter-rows .board')).toHaveCount(0); // no little boards in the rows
  await expect(confirm).toBeDisabled();

  await page.getByTestId('all-black').click();
  await expect(page.locator('[data-testid="row-side"][data-color="black"]')).toHaveCount(14);
  await expect(confirm).toHaveText('Import 14 chapters as Black');
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await expect(confirm).toBeEnabled();

  await sides.nth(2).click();
  await expect(sides.nth(2)).toHaveAttribute('data-color', 'white');
  await expect(page.getByTestId('all-mixed')).toHaveText('Mixed');
  await expect(rows.nth(2)).toHaveAttribute('data-changed', 'true');
  await expect(page.getByTestId('all-black')).toHaveAttribute('aria-pressed', 'false');
  await expect(confirm).toHaveText('Import 14 chapters');

  await page.getByTestId('all-author').click();
  await expect(sides.nth(0)).toHaveAttribute('data-color', 'white');
  await expect(sides.nth(1)).toHaveAttribute('data-color', 'black');
  await expect(page.getByTestId('all-mixed')).toHaveCount(0);

  // the end position, from the chapter's name
  await page.getByTestId('chapter-peek').first().click();
  await expect(page.getByTestId('chapter-board')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('chapter-board')).toHaveCount(0);

  await page.getByTestId('chapters-none').click();
  await expect(page.getByTestId('chapters-count')).toHaveText('0 of 14 chapters selected');
  await expect(confirm).toBeDisabled();
  await expect(page.getByTestId('chapters-needed')).toHaveText('Choose at least one chapter first');

  await page.getByTestId('chapters-all').click();
  await rows.nth(0).getByRole('checkbox').uncheck();
  await rows.nth(1).getByRole('checkbox').uncheck();
  await expect(page.getByTestId('chapters-count')).toHaveText('12 of 14 chapters selected');
  await page.getByTestId('all-black').click();
  await expect(confirm).toHaveText('Import 12 chapters as Black');
  // the button stays at the top while the list is scrolled
  await rows.last().scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await confirm.click();
  await expect(page.getByTestId('add-preview')).toHaveCount(0);
});

test('one chapter: the two little boards, with the suggestion below the board', async ({ page }) => {
  await open(page, 1);
  await expect(page.getByTestId('all-sides')).toHaveCount(0);
  await expect(page.locator('[data-testid="side-question"] .board')).toHaveCount(2);
  const tag = (await page.getByTestId('side-suggested').boundingBox())!;
  const board = (await page.getByTestId('side-white').locator('.board').boundingBox())!;
  expect(tag.y).toBeGreaterThanOrEqual(board.y + board.height);
  await expect(page.getByTestId('add-confirm')).toHaveText('Add to my repertoire');
});
