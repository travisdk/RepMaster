import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Exactly this control of the top bar says it is the current page. */
async function expectCurrent(page: Page, name: string) {
  const current = page.locator('header.topbar [aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveAttribute('data-testid', `nav-${name}`);
}

const widths = (page: Page) => page.locator('header.topbar nav > .nav-item').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));

test('the top bar marks where the user is', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/');
  await expectCurrent(page, 'home');
  const before = await widths(page);
  const height = (await page.locator('header.topbar').boundingBox())!.height;

  await page.getByTestId('nav-add').click();
  await expectCurrent(page, 'add');
  await page.getByTestId('add-input').fill('1. e4 e5 2. Nf3 Nc6 3. Bc4');
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  // Learn belongs to Repertoire
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await expectCurrent(page, 'repertoire');

  await page.getByTestId('nav-repertoire').click();
  await expectCurrent(page, 'repertoire');
  await page.getByTestId('rep-white').getByText('Italian Game').first().click();
  await expect(page.getByTestId('opening-board')).toBeVisible();
  await expectCurrent(page, 'repertoire');

  await page.getByTestId('nav-analysis').click();
  await expectCurrent(page, 'analysis');
  await page.getByTestId('nav-games').click();
  await expectCurrent(page, 'games');

  // the current item is bold with a line under it, and nothing has changed size
  expect(await widths(page)).toEqual(before);
  expect((await page.locator('header.topbar').boundingBox())!.height).toBe(height);
  const games = page.getByTestId('nav-games');
  await expect(games).toHaveCSS('font-weight', '700');
  expect(await games.evaluate((el) => getComputedStyle(el, '::after').height)).toBe('3px');
  await page.locator('header.topbar').screenshot({ path: 'docs/screenshots/78-topbar-current-1180.png' });

  await page.getByTestId('nav-settings').click();
  await expectCurrent(page, 'settings');
});

test('at 390 px the current item lies in "More", which is marked for it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const more = page.getByTestId('nav-more');
  await expect(more).toBeVisible();
  await expect(more).not.toHaveClass(/active/);
  await more.click();
  await page.getByTestId('nav-analysis').click();
  await expect(more).toHaveClass(/active/);
  await expect(more).toHaveAttribute('aria-current', 'true');
  await page.locator('header.topbar').screenshot({ path: 'docs/screenshots/79-topbar-current-390.png' });
  await more.click();
  await expectCurrent(page, 'analysis');
  await page.screenshot({ path: 'test-results/topbar-more-open-390.png', clip: { x: 0, y: 0, width: 390, height: 420 } });
});
