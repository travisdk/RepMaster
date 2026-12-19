import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork, playLearnLine } from './helpers';

/** A long study comment with web addresses: it does not fit in eight lines, so it folds in Learn. */
const LONG_COMMENT =
  'Black keeps the bishop flexible with a6, and this is why the move is taught before the others. ' +
  'If White goes on with 4. Ba4, Black can answer with Nf6 and the pawn structure stays healthy. ' +
  'The point is to wait and see where White commits the pieces before Black decides on the centre. ' +
  'Many players at this level miss that the move also prepares b5 when the bishop has to move again. ' +
  'For the whole discussion of the idea, see https://www.example.org/study/caro-kann-ideas for the notes. ' +
  'The same ideas are treated in a short article at https://example.com/articles/ruy-lopez-a6-ideas.';

/** Black's Ruy Lopez: the main line ends with a6 (long comment); the variation 2. Bc4 Nf6 is the second line, with a short comment. */
const PGN = `1. e4 e5 2. Nf3 (2. Bc4 Nf6 { Short idea. }) 2... Nc6 3. Bb5 a6 { ${LONG_COMMENT} }`;

/** The phrase only the long comment contains: counted in the page to see that the text is not shown twice. */
const PHRASE = 'Black keeps the bishop';

const VIEWPORTS = [
  ['1180 x 800', 1180, 800],
  ['1024 x 700', 1024, 700],
  ['390 x 844', 390, 844],
] as const;

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Imports the line from the home page (the page must be open already) and lands in Learn. */
async function importLine(page: Page) {
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
}

/** How many times the text stands in the page, as the reader would get it from the text (folded text included). */
const countIn = (page: Page, text: string) => page.evaluate((s) => document.body.textContent!.split(s).length - 1, text);

/** The next-line button is in view, and the action line sits inside the window. */
async function expectActionsInWindow(page: Page, height: number) {
  await expect(page.getByTestId('learn-next')).toBeInViewport();
  const bar = (await page.getByTestId('learn-actions').boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(height + 1);
}

for (const [name, width, height] of VIEWPORTS) {
  test(`${name}: when the line is done, Next line is in view without scrolling; the long comment folds, and its text is shown once`, async ({ page }) => {
    await page.goto('/');
    await importLine(page); // imported at the app's own size, the navigation is complete there
    await page.setViewportSize({ width, height });
    await playLearnLine(page, 'black');

    const next = page.getByTestId('learn-next');
    await expect(next).toBeVisible();
    await expectActionsInWindow(page, height);
    await expect(next).toBeFocused();

    // the comment is folded to a part of its text, with "Show more"
    const comment = page.getByTestId('comment-text');
    await expect(comment).toContainText(PHRASE);
    await expect(comment).toHaveAttribute('data-expanded', 'false');
    const more = page.getByTestId('comment-more');
    await expect(more).toHaveText('Show more');
    const folded = (await comment.boundingBox())!.height;

    // the same comment is not repeated in the Why? box under the board
    await expect(page.getByTestId('why-box')).toHaveCount(0);
    expect(await countIn(page, PHRASE)).toBe(1);

    // unfolded, the whole text is there and the button folds it again; the action line stays in view meanwhile
    await more.click();
    await expect(comment).toHaveAttribute('data-expanded', 'true');
    await expect(page.getByTestId('comment-more')).toHaveText('Show less');
    expect((await comment.boundingBox())!.height).toBeGreaterThan(folded);
    await expectActionsInWindow(page, height);
    await page.getByTestId('comment-more').click();
    await expect(comment).toHaveAttribute('data-expanded', 'false');

    // the end of the page is never covered by the action line
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const last = (await page.getByTestId('line-done').boundingBox())!;
    const bar = (await page.getByTestId('learn-actions').boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(bar.y + 1);
    await expect(next).toBeInViewport();
  });
}

test('the link in a comment opens outside the app; the address is shown short', async ({ page }) => {
  await page.goto('/');
  await importLine(page);
  await playLearnLine(page, 'black');
  await page.getByTestId('comment-more').click();

  const link = page.getByRole('link', { name: 'www.example.org/study/caro-kann-ideas' });
  await expect(link).toHaveAttribute('href', 'https://www.example.org/study/caro-kann-ideas');
  await expect(page.getByRole('link', { name: 'example.com/articles/ruy-lopez-a6-ideas' })).toHaveAttribute('href', 'https://example.com/articles/ruy-lopez-a6-ideas');
  await expect(page.getByTestId('comment-text')).not.toContainText('https://');

  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  expect(popup.url()).toContain('www.example.org/study/caro-kann-ideas');
  await expect(page.getByTestId('learn-next')).toBeVisible(); // the lesson stays where it was
});

test('Enter goes on to the next line; the shortcut is written on the button; a short comment has no "Show more"', async ({ page }) => {
  await page.goto('/');
  await importLine(page);
  await playLearnLine(page, 'black');
  const next = page.getByTestId('learn-next');
  await expect(next).toContainText('Next line → / Enter');
  await expect(next).toBeFocused();
  await expect(page.getByText('Line 1 of 2', { exact: true })).toBeVisible();

  await page.keyboard.press('Enter');
  await expect(page.getByText('Line 2 of 2', { exact: true })).toBeVisible();
  await playLearnLine(page, 'black');

  // the last line: the same shortcut, and it is "Finish"
  await expect(page.getByTestId('comment-text')).toContainText('Short idea.');
  await expect(page.getByTestId('comment-more')).toHaveCount(0);
  await expect(page.getByTestId('comment-text')).toHaveAttribute('data-expanded', 'true');
  await expect(page.getByTestId('learn-next')).toContainText('Finish → / Enter');
  await expect(page.getByTestId('learn-next')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('learn-board')).toHaveCount(0); // back on the opening's page
});

test('in Danish: "Vis mere" folds the comment, and the shortcut is written in Danish', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('language').selectOption('da');
  await page.getByTestId('nav-home').click();
  await importLine(page);
  await playLearnLine(page, 'black');
  await expect(page.getByTestId('comment-more')).toHaveText('Vis mere');
  await expect(page.getByTestId('learn-next')).toContainText('Næste linje → / Enter');
  await expect(page.getByTestId('learn-actions')).toHaveAttribute('aria-label', 'Handlinger for linjen');
  await page.getByTestId('comment-more').click();
  await expect(page.getByTestId('comment-more')).toHaveText('Vis mindre');
});
