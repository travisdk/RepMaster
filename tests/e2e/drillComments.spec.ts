import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork, playLearnLine, playMove } from './helpers';

/** A long study comment with web addresses, on Black's first move e5 (the first answer in Drill). */
const LONG_COMMENT =
  'Black meets the first move with the central pawn, and this is the reason the move is taught before the knight. ' +
  'After 2. Nf3 the knight on c6 is the natural answer, because it pressures the pawn on e4 and keeps the way to d4 open. ' +
  'Many players at this level play the quick pawn move instead and lose the grip on the centre in a few moves. ' +
  'The full discussion of the idea is at https://www.example.org/study/knight-first-ideas, with a few model games. ' +
  'For the same idea in another setting, see https://example.com/articles/caro-knight-first.';

const PGN = `1. e4 e5 { ${LONG_COMMENT} } 2. Nf3 Nc6 3. Bb5 a6`;

/** The phrase only the long comment contains. */
const PHRASE = 'Black meets the first move';

/** Black's moves in this line, by SAN, as the squares to play (the Drill asks by SAN). */
const SQUARES: Record<string, [string, string]> = { e5: ['e7', 'e5'], Nc6: ['b8', 'c6'], a6: ['a7', 'a6'] };

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Imports the line, learns it, and starts Drill on it (the app's own size, then resized by the test). */
async function startDrill(page: Page) {
  await test.step('import', async () => {
    await page.goto('/');
    await page.getByTestId('nav-add').click();
    await page.getByTestId('add-input').fill(PGN);
    await expect(page.getByTestId('add-preview')).toBeVisible();
    await chooseSide(page, 'black');
    await page.getByTestId('add-confirm').click();
    await continueAfterImport(page);
    await expect(page.getByTestId('learn-board')).toBeVisible();
  });
  await test.step('learn', async () => {
    await playLearnLine(page, 'black');
    await expect(page.getByTestId('line-done')).toBeVisible();
  });
  await test.step('start drill', async () => {
    await page.getByTestId('nav-home').click();
    await page.getByTestId('train-now').click();
    await expect(page.getByTestId('drill-prompt')).toHaveAttribute('data-phase', 'ask', { timeout: 15_000 });
  });
}

const countIn = (page: Page, text: string) => page.evaluate((s) => document.body.textContent!.split(s).length - 1, text);

for (const [name, width, height] of [
  ['1180 x 800', 1180, 800],
  ['390 x 844', 390, 844],
] as const) {
  test(`Drill ${name}: a long comment folds to "Show more", the action line stays in view, and the text is shown once`, async ({ page }) => {
    await startDrill(page);
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId('drill-board')).toBeInViewport();

    // a wrong answer reveals the answer and its comment
    await expect(page.getByTestId('drill-prompt')).toHaveAttribute('data-expected', 'e5');
    await playMove(page, 'drill-board', 'a7', 'a5', 'black');
    await expect(page.getByTestId('drill-prompt')).toHaveAttribute('data-phase', 'revealed', { timeout: 10_000 });

    const comment = page.getByTestId('drill-comment-text');
    await expect(comment).toContainText(PHRASE);
    await expect(comment).toHaveAttribute('data-expanded', 'false');
    await expect(page.getByTestId('drill-comment-more')).toHaveText('Show more');
    expect(await countIn(page, PHRASE)).toBe(1);

    // the action line with the buttons is in the window, folded text or not
    const show = page.getByTestId('show-me');
    await expect(show).toBeInViewport();
    await expect(page.getByTestId('hint')).toBeInViewport();
    const bar = (await page.getByTestId('drill-actions').boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(height + 1); // the line sits inside the window
    await page.getByTestId('drill-comment-more').click();
    await expect(comment).toHaveAttribute('data-expanded', 'true');
    await expect(page.getByTestId('drill-comment-more')).toHaveText('Show less');
    await expect(show).toBeInViewport();
    await page.getByTestId('drill-comment-more').click();
    await expect(comment).toHaveAttribute('data-expanded', 'false');

    // show the move and go on with the rest of the line
    await show.click();
    await expect(page.getByTestId('drill-prompt')).toHaveAttribute('data-expected', 'Nc6', { timeout: 15_000 });
    await playMove(page, 'drill-board', ...SQUARES.Nc6!, 'black');
    await expect(page.getByTestId('drill-prompt')).toHaveAttribute('data-expected', 'a6', { timeout: 15_000 });
    await playMove(page, 'drill-board', ...SQUARES.a6!, 'black');
  });
}

test('Drill: the links in a comment are links that open outside the app', async ({ page }) => {
  await startDrill(page);
  await playMove(page, 'drill-board', 'a7', 'a5', 'black');
  await expect(page.getByTestId('drill-prompt')).toHaveAttribute('data-phase', 'revealed', { timeout: 10_000 });
  await page.getByTestId('drill-comment-more').click();
  const link = page.getByRole('link', { name: 'www.example.org/study/knight-first-ideas' });
  await expect(link).toHaveAttribute('href', 'https://www.example.org/study/knight-first-ideas');
  await expect(page.getByTestId('drill-comment-text')).not.toContainText('https://');
  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  expect(popup.url()).toContain('www.example.org/study/knight-first-ideas');
});
