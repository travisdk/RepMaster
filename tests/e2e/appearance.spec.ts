import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

const root = (page: Page) => page.locator('html');
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const LIGHT = 'rgb(246, 245, 241)';
const DARK = 'rgb(27, 30, 28)';
/** The choice has reached the saved data (it is written to the browser's storage a moment after it is made). */
const saved = (page: Page, key: string, value: string) =>
  expect
    .poll(() => page.evaluate((k) => (window as unknown as { __repmaster: { repos: { settings: { getRaw(k: string): Promise<unknown> } } } }).__repmaster.repos.settings.getRaw(k), key))
    .toBe(value);

test('light also on a dark system; "Dark" is applied, remembered, and there before the first draw', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(root(page)).toHaveAttribute('data-theme', 'light');
  expect(await background(page)).toBe(LIGHT);

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('look-dark').click();
  await expect(root(page)).toHaveAttribute('data-theme', 'dark');
  expect(await background(page)).toBe(DARK);
  await page.getByTestId('accent-purple').click();
  await page.getByTestId('board-blue').click();
  await saved(page, 'boardColors', 'blue');
  // the browser build writes what is saved to its storage half a second later
  await expect.poll(() => page.evaluate(() => localStorage.getItem('repmaster-db'))).not.toBeNull();

  // the theme is on the root element before the app's own code runs
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      (window as unknown as { __first?: string }).__first ??= document.documentElement.dataset.theme;
    });
  });
  await page.reload();
  await expect(page.getByTestId('nav-settings')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __first?: string }).__first)).toBe('dark');
  await expect(root(page)).toHaveAttribute('data-theme', 'dark');
  await expect(root(page)).toHaveAttribute('data-accent', 'purple');
  await expect(root(page)).toHaveAttribute('data-board', 'blue');
  expect(await background(page)).toBe(DARK);
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('look-dark')).toHaveAttribute('aria-checked', 'true');
});

test('"Follow the system" follows it, dark and light', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('look-system').click();
  await expect(root(page)).toHaveAttribute('data-theme', 'dark');
  expect(await background(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root(page)).toHaveAttribute('data-theme', 'light');
  expect(await background(page)).toBe(LIGHT);
});

test('the dark theme on Home, Learn and the opening page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('look-dark').click();
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/90-dark-learn.png' });
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').first().locator('.card-main').click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/90-dark-opening.png' });
  await page.getByTestId('nav-home').click();
  await expect(page.getByTestId('featured')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/90-dark-home.png' });
});
