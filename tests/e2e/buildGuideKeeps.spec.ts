import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockEngine, mockNetwork } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Home (unless the search is already on screen), search for an opening and open its group. */
async function openGroup(page: Page, search: string, title: string) {
  if (!(await page.getByTestId('search').isVisible())) await page.getByTestId('nav-home').click();
  await page.getByTestId('search').fill(search);
  await page.getByTestId('search-results').getByText(title, { exact: true }).first().click();
  await expect(page.getByTestId('build-btn')).toBeVisible();
}

test('the build guide is the one in progress: started from an opening, it stands on the same step with the same choices from "My repertoire"', async ({ page }) => {
  await mockEngine(page, { byFen: {} });
  await page.goto('/');
  await openGroup(page, 'italian game', 'Italian Game');
  await page.getByTestId('color-white').click();
  await page.getByTestId('build-btn').click();
  await expect(page.getByTestId('build-opening')).toContainText('Italian Game');
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-next').click();
  await page.getByTestId('coverage-thorough').click();
  await expect(page.getByTestId('build-guide')).toHaveAttribute('data-step', '3');

  // away to Home, then "Build my repertoire" from My repertoire: the same guide, not an empty one
  await page.getByTestId('nav-home').click();
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('build-from-repertoire').click();
  await expect(page.getByTestId('build-guide')).toHaveAttribute('data-step', '3');
  await expect(page.getByTestId('coverage-thorough')).toBeChecked();
  await expect(page.getByTestId('build-ask')).toHaveCount(0);

  // and the opening is still the one chosen in step 1
  await page.getByTestId('build-prev').click();
  await page.getByTestId('build-prev').click();
  await expect(page.getByTestId('build-opening')).toContainText('Italian Game');
});

test('another opening asked for while a build is under way: the user is asked, and the one under way stays unless the user chooses otherwise', async ({ page }) => {
  await mockEngine(page, { byFen: {} });
  await page.goto('/');
  await openGroup(page, 'italian game', 'Italian Game');
  await page.getByTestId('color-white').click();
  await page.getByTestId('build-btn').click();
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-next').click();
  await page.getByTestId('coverage-thorough').click();

  await openGroup(page, 'london system', 'London System');
  await page.getByTestId('build-btn').click();
  await expect(page.getByTestId('build-ask')).toBeVisible();
  await expect(page.getByTestId('build-ask-text')).toContainText('Italian Game (white)');
  await expect(page.getByTestId('build-ask-text')).toContainText('London System');
  await page.screenshot({ path: 'docs/screenshots/46-build-ask.png' });

  // continue the Italian one: nothing is lost, and nothing is started over
  await page.getByTestId('build-ask-keep').click();
  await expect(page.getByTestId('build-ask')).toHaveCount(0);
  await expect(page.getByTestId('build-guide')).toHaveAttribute('data-step', '3');
  await expect(page.getByTestId('coverage-thorough')).toBeChecked();

  // the same question again from another visit: start over with London System, on step 1
  await openGroup(page, 'london system', 'London System');
  await page.getByTestId('build-btn').click();
  await expect(page.getByTestId('build-ask')).toBeVisible();
  await page.getByTestId('build-ask-restart').click();
  await expect(page.getByTestId('build-guide')).toHaveAttribute('data-step', '1');
  await expect(page.getByTestId('build-opening')).toContainText('London System');
});
