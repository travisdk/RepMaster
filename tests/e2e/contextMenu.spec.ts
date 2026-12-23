import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockNetwork } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** Right-clicks and says whether the browser's own menu was taken away. */
async function prevented(page: Page, testIdOrSelector: string, position?: { x: number; y: number }): Promise<boolean> {
  await page.evaluate(() => {
    const w = window as unknown as { __menu?: boolean };
    delete w.__menu;
    // on the window, so it is asked after every handler of the page
    window.addEventListener('contextmenu', (e) => (w.__menu = e.defaultPrevented), { once: true });
  });
  await page.locator(testIdOrSelector).first().click({ button: 'right', position });
  return page.evaluate(() => (window as unknown as { __menu: boolean }).__menu);
}

test('a right click gives no browser menu, except in a text field and on marked text', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  await expect(page.getByTestId('analysis-board')).toBeVisible();
  expect(await prevented(page, '[data-testid="analysis-board"]')).toBe(true);
  expect(await prevented(page, 'h1')).toBe(true);

  await page.getByTestId('nav-add').click();
  expect(await prevented(page, '[data-testid="add-input"]')).toBe(false);

  await page.locator('h1:visible').selectText();
  // on the marked letters: WebKit drops the marking on a right click in the empty part of the heading's box
  expect(await prevented(page, 'h1:visible', { x: 10, y: 10 })).toBe(false);
});
