import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

/** Ends with a piece move by each side that leaves the named openings: 3…Qh4 and 5.Kf1. */
const PGN = '[Event "Italian"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 (3... Qh4) 4. c3 Nf6 5. Kf1 *';

async function setUp(page: Page) {
  await mockNetwork(page, { explorer: 'auth', requests: [] });
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('move-notation').selectOption('symbols');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
}

test('symbols: the tree and "You are in" show them for both sides, without a background; letters remove them', async ({ page }) => {
  await setUp(page);
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').first().locator('.card-main').click();
  const tree = page.getByTestId('notation-tree');
  // White's and Black's knight, the same glyph
  await expect(tree.locator('[data-san="Nf3"] .fig')).toHaveText('♞︎');
  await expect(tree.locator('[data-san="Nc6"] .fig')).toHaveText('♞︎');
  const backgrounds = () => page.locator('.fig').evaluateAll((all) => [...new Set(all.map((f) => getComputedStyle(f).backgroundColor))]);

  // out of the named openings the box says after which move the name belongs
  const last = page.getByTestId('named-after');
  await tree.locator('[data-san="Kf1"]').click();
  await expect(last).toContainText('4...♞︎f6'); // Black's knight
  await tree.locator('[data-san="Qh4"]').click();
  await expect(last).toContainText('3.♝︎c4'); // White's bishop

  for (const theme of ['light', 'dark'] as const) {
    await page.getByTestId('nav-settings').click();
    await page.getByTestId(`look-${theme}`).click();
    await page.getByTestId('nav-repertoire').click();
    await page.getByTestId('opening-card').first().locator('.card-main').click();
    await tree.locator('[data-san="Qh4"]').click();
    await expect(last.locator('.fig')).toBeVisible();
    expect(await backgrounds()).toEqual(['rgba(0, 0, 0, 0)']);
    // the selected move stands on a coloured ground: its symbol takes the text colour there
    const colour = (el: Element) => getComputedStyle(el).color;
    const selected = tree.locator('[data-selected]');
    expect(await selected.locator('.fig').evaluate(colour)).toBe(await selected.locator('.nt-san').evaluate(colour));
    await page.screenshot({ path: `docs/screenshots/92-symbols-${theme}.png` });
  }

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('move-notation').selectOption('letters');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').first().locator('.card-main').click();
  await tree.locator('[data-san="Qh4"]').click();
  await expect(last).toContainText('after 3.Bc4'); // letters again
  await expect(tree.locator('.fig')).toHaveCount(0);
  await expect(last.locator('.fig')).toHaveCount(0);
});
