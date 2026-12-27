import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

/** One column on a phone, two on a laptop, three on a wide screen; the board and what works it stay on screen. */
const RUY = '1. e4 e5 2. Nf3 Nc6 (2... d6 3. d4) 3. Bb5 a6 4. Ba4 Nf6';
const WIDE = { width: 1920, height: 1080 };
const LAPTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** How many columns the parts of a board page stand in: the number of different left edges. */
const columns = (page: Page) =>
  page.evaluate(() => {
    const grid = document.querySelector('.two-col')!;
    const lefts = new Set<number>();
    const visit = (el: Element) => {
      // Learn and Drill dissolve their right column on a phone, so that the action line can stick
      if (getComputedStyle(el).display === 'contents') return void Array.from(el.children).forEach(visit);
      lefts.add(Math.round(el.getBoundingClientRect().left));
    };
    Array.from(grid.children).forEach(visit);
    // the dissolved column's parts may be indented a little: count edges that are far apart
    return [...lefts].sort((a, b) => a - b).filter((x, i, all) => i === 0 || x - all[i - 1]! > 100).length;
  });

async function expectInWindow(page: Page, ...ids: string[]) {
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const id of ids) await expect(page.getByTestId(id).first()).toBeInViewport({ ratio: 0.99 });
}
const noSideways = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
const shot = async (page: Page, name: string) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
};

async function checkBoardPage(page: Page, name: string, ...ids: string[]) {
  await page.setViewportSize(WIDE);
  await expect.poll(() => columns(page)).toBe(3);
  await expectInWindow(page, ...ids);
  await noSideways(page);
  await shot(page, `${name}-1920`);
  await page.setViewportSize(LAPTOP);
  await expect.poll(() => columns(page)).toBe(2);
  await expectInWindow(page, ...ids);
  await noSideways(page);
  await shot(page, `${name}-1280`);
  await page.setViewportSize(PHONE);
  await expect.poll(() => columns(page)).toBe(1);
  await noSideways(page);
}

test('the opening page, Learn and Analysis: three columns, two, and one', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(RUY);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await checkBoardPage(page, '89-wide-learn', 'learn-board', 'learn-actions');

  await page.setViewportSize(LAPTOP);
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').first().locator('.card-main').click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();
  await checkBoardPage(page, '89-wide-opening', 'opening-board', 'tree-bar', 'phases');

  await page.setViewportSize(LAPTOP);
  await page.getByTestId('nav-analysis').click();
  await expect(page.getByTestId('analysis-board')).toBeVisible();
  await checkBoardPage(page, '89-wide-analysis', 'analysis-board', 'engine-toggle', 'an-back', 'an-forward');
});

test('Home, Repertoire and Settings use the width: cards and sections side by side', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(RUY);
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  for (const size of [WIDE, LAPTOP]) {
    await page.setViewportSize(size);
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('featured')).toBeVisible();
    await noSideways(page);
    await shot(page, `89-wide-home-${size.width}`);
    await page.getByTestId('nav-repertoire').click();
    await expect(page.getByTestId('rep-white')).toBeVisible();
    await noSideways(page);
    await shot(page, `89-wide-repertoire-${size.width}`);
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('authors')).toBeVisible();
    const edges = () => page.locator('.settings-col > section').evaluateAll((all) => new Set(all.map((s) => Math.round(s.getBoundingClientRect().left))).size);
    await expect.poll(edges).toBe(size.width === 1920 ? 3 : 2);
    await noSideways(page);
    await shot(page, `89-wide-settings-${size.width}`);
  }
  await page.setViewportSize(PHONE);
  await noSideways(page);
});
