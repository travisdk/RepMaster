import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork, playLearnLine } from './helpers';

/**
 * Three lines for Black. Black's moves: line 1 e5 Nc6 a6; line 2 e5 Nc6 Bc5; line 3 e5 Nf6.
 * Drill asks the moves of the whole opening from the opening page, or only the moves of one branch of the tree.
 */
const PGN = '1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Imports the PGN for Black, learns all three lines in Learn, and ends on the opening's page. */
async function learnAllLines(page: Page) {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  for (let line = 1; line <= 3; line++) {
    await playLearnLine(page, 'black');
    await page.getByTestId('learn-next').click();
  }
  // the last "Finish" goes back to the opening's page
  await expect(page.getByTestId('phase-drill')).toBeVisible();
}

test('Drill from the opening page asks all of Black\'s moves; a branch set aside takes its own moves out of "Train this branch"', async ({ page }) => {
  await learnAllLines(page);

  // the whole opening: e5, Nc6, a6, Bc5 and Nf6
  await page.getByTestId('phase-drill').click();
  await expect(page.getByTestId('drill-progress')).toContainText('of 5');
  await page.getByTestId('drill-quit').click();
  await page.getByTestId('nav-repertoire').click();
  await page.locator('.card-main').first().click();
  await expect(page.getByTestId('phase-drill')).toBeVisible();

  // the branch 3. Bc4 Bc5 set aside: "Train this branch" is off for it
  const branch = page.getByTestId('nt-var').filter({ has: page.locator('.nt-num', { hasText: '3.' }) }).first();
  await branch.getByTestId('nt-fold').click();
  await branch.getByTestId('nt-move').first().click();
  await expect(page.getByTestId('tree-train')).toBeEnabled();
  await page.getByTestId('tree-park').click();
  await expect(page.getByTestId('tree-train')).toBeDisabled();
});
