import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockNetwork, expectDialog } from './helpers';

// The opening search on the analysis board, and the moves an opening page sends to it.

async function analysis(page: Page) {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  await expect(page.getByTestId('analysis-board')).toBeVisible();
}

const moves = async (page: Page) => (await page.getByTestId('an-move').allTextContents()).join(' ');
const NAJDORF = 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6';

test('a name puts the opening on the board with its moves', async ({ page }) => {
  await analysis(page);
  await page.getByTestId('an-opening').fill('najdorf');
  const first = page.getByTestId('an-opening-pick').first();
  await expect(first).toContainText('B90');
  await expect(first).toContainText('1. e4 c5');
  await page.getByTestId('an-opening').press('Enter');
  await expect.poll(() => moves(page)).toBe(NAJDORF);
  await expect(page.getByTestId('you-are-in')).toContainText('Najdorf');
  await expect(page.getByTestId('an-move').last()).toHaveAttribute('data-current', 'true');
  await expect(page.getByTestId('analysis-board')).toHaveClass(/orientation-black/);
  await expect(page.getByTestId('an-opening')).toHaveValue('');
});

test('an ECO code, the arrow keys, Escape, and the question before moves are replaced', async ({ page }) => {
  await analysis(page);
  const field = page.getByTestId('an-opening');
  await field.fill('D02');
  await expect(page.getByTestId('an-opening-pick').first()).toContainText('London System');
  await field.press('Escape');
  await expect(page.getByTestId('an-opening-results')).toHaveCount(0);

  await field.fill('D02');
  await field.press('ArrowDown');
  await expect(page.getByTestId('an-opening-pick').first()).toHaveAttribute('aria-current', 'true');
  await field.press('ArrowDown');
  await field.press('ArrowUp');
  await field.press('Enter');
  await expect.poll(() => moves(page)).toBe('d4 d5 Nf3 Nf6 Bf4');

  await field.fill('najdorf');
  await field.press('Enter');
  await expectDialog(page, 'replace-analysis');
  await expect(page.getByTestId('replace-analysis')).toContainText('Replace the current analysis?');
  await page.getByTestId('replace-cancel').click();
  await expect.poll(() => moves(page)).toBe('d4 d5 Nf3 Nf6 Bf4');

  await field.fill('najdorf');
  await field.press('Enter');
  await page.getByTestId('replace-save').click();
  await expect.poll(() => moves(page)).toBe(NAJDORF);
  await expect(page.getByTestId('saved-open')).toHaveCount(1);
});

test('"Analyse this position" on an opening page brings the moves', async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('search').fill('najdorf');
  await page.getByTestId('search').press('Enter');
  await page.getByTestId('analyse-position').click();
  await expect.poll(() => moves(page)).toBe(NAJDORF);
});

test('the field and its hits fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('search').fill('najdorf');
  await page.getByTestId('search').press('Enter');
  await page.getByTestId('analyse-position').click();
  await page.getByTestId('an-opening').fill('najdorf');
  await page.getByTestId('an-opening').scrollIntoViewIfNeeded();
  const box = (await page.getByTestId('an-opening-results').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'docs/screenshots/90-analysis-opening-mobile.png' });
});

test('screenshot of the hits on a wide window', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await analysis(page);
  await page.getByTestId('an-opening').fill('najdorf');
  await expect(page.getByTestId('an-opening-pick').first()).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/90-analysis-opening-desktop.png' });
});
