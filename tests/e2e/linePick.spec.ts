import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chooseSide, continueAfterImport, mockNetwork, playLearnLine } from './helpers';

const DIR = join(process.cwd(), 'docs/screenshots');
mkdirSync(DIR, { recursive: true });
// SHOTS=name1,name2 (set by pnpm test:visual) saves only those screenshots; the flow still runs through.
const only = process.env.SHOTS ? new Set(process.env.SHOTS.split(',').map((s) => s.trim())) : undefined;
const shot = async (page: Page, name: string) => {
  if (only && !only.has(name)) return;
  await page.screenshot({ path: join(DIR, `${name}.png`) });
};

/**
 * Three lines for Black. Black's moves: line 1 Nc6 a6; line 2 Nc6 Bc5; line 3 Nf6.
 * With only line 1 picked for training, Drill asks just the two moves of line 1.
 */
const PGN = '1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Quits Drill (it goes home) and opens the opening's page again from the Repertoire list. */
async function backToOpening(page: Page) {
  await page.getByTestId('drill-quit').click();
  await page.getByTestId('nav-repertoire').click();
  await page.locator('.card-main').first().click();
  await expect(page.getByTestId('phase-drill')).toBeVisible();
}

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

test('the opening page lets you pick lines; Drill asks only the moves of the lines picked', async ({ page }) => {
  await learnAllLines(page);

  const picks = page.getByTestId('line-pick');
  await expect(picks).toHaveCount(3);
  await expect(picks.nth(0)).toBeChecked();
  await expect(picks.nth(1)).toBeChecked();
  await expect(picks.nth(2)).toBeChecked();
  await expect(page.getByTestId('lines-picked')).toHaveCount(0);

  // all lines: Drill asks Black's moves of all three lines (e5, Nc6, a6, Bc5, Nf6)
  await page.getByTestId('phase-drill').click();
  await expect(page.getByTestId('drill-progress')).toContainText('of 5');
  await backToOpening(page);

  // only line 1 picked
  await picks.nth(1).uncheck();
  await picks.nth(2).uncheck();
  await expect(page.getByTestId('lines-picked')).toHaveText('Practising 1 of 3 lines');
  await shot(page, '43-opening-line-pick');
  await page.getByTestId('phase-drill').click();
  // line 1 for Black: e5, Nc6 and a6
  await expect(page.getByTestId('drill-progress')).toHaveText(/ of 3$/);
  // the first question is Black's e5, the first move of line 1 (the app plays White's e4)
  const prompt = page.getByTestId('drill-prompt');
  await expect(prompt).toHaveAttribute('data-phase', 'ask', { timeout: 15_000 });
  expect(await prompt.getAttribute('data-expected')).toBe('e5');
});

test('with every line left out, Train is off; picking a line again turns it on', async ({ page }) => {
  await learnAllLines(page);
  const picks = page.getByTestId('line-pick');
  for (let i = 0; i < 3; i++) await picks.nth(i).uncheck();
  await expect(page.getByTestId('phase-drill')).toBeDisabled();
  await picks.nth(0).check();
  await expect(page.getByTestId('phase-drill')).toBeEnabled();
});
