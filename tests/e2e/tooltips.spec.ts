import { devices, expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
});

const tooltip = (page: Page) => page.getByRole('tooltip');

async function openImported(page: Page) {
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. e4 e5 2. Nf3 Nc6 3. Bc4');
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').first().locator('.card-main').click();
}

test('hover shows the tooltip after a moment; keyboard focus shows it at once; Escape closes it', async ({ page }) => {
  await page.clock.install();
  const gear = page.getByTestId('nav-settings');
  await gear.hover();
  await page.clock.runFor(300);
  await expect(tooltip(page)).toHaveCount(0);
  await page.clock.runFor(300);
  await expect(tooltip(page)).toHaveText('Settings');
  await expect(gear).toHaveAttribute('aria-describedby', 'app-tooltip');
  // inside the window, under the top bar
  const box = (await tooltip(page).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box.y).toBeGreaterThan((await gear.boundingBox())!.y);
  await page.mouse.move(5, 400);
  await expect(tooltip(page)).toHaveCount(0);
  await expect(gear).not.toHaveAttribute('aria-describedby');

  // the clock stands still from here: focus needs no delay
  await page.getByTestId('toggle-fullscreen').focus();
  await page.keyboard.press('Tab');
  await expect(gear).toBeFocused();
  await expect(tooltip(page)).toHaveText('Settings');
  await page.keyboard.press('Escape');
  await expect(tooltip(page)).toHaveCount(0);
});

test('a button that is off says why, and a click on it does nothing', async ({ page }) => {
  await openImported(page);
  await page.getByTestId('notation-tree').locator('[data-san="Nf3"]').click();
  const train = page.getByTestId('tree-train');
  await expect(train).toHaveAttribute('aria-disabled', 'true');
  await train.hover();
  await expect(tooltip(page)).toHaveText('Learn some lines first, then the branch can be trained');
  await train.click({ force: true });
  await expect(page.getByTestId('tree-bar')).toBeVisible();
  for (const theme of ['light', 'dark'] as const) {
    await page.getByTestId('nav-settings').click();
    await page.getByTestId(`look-${theme}`).click();
    await page.getByTestId('nav-repertoire').click();
    await page.getByTestId('opening-card').first().locator('.card-main').click();
    await page.getByTestId('notation-tree').locator('[data-san="Nf3"]').click();
    await page.getByTestId('tree-train').hover();
    await expect(tooltip(page)).toBeVisible();
    await page.screenshot({ path: `docs/screenshots/93-tooltip-${theme}.png` });
  }
});

test('switched off in Settings: no tooltip', async ({ page }) => {
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('tooltips-setting').uncheck();
  await page.getByTestId('toggle-fullscreen').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('nav-settings')).toBeFocused();
  await expect(tooltip(page)).toHaveCount(0);
  await expect(page.getByTestId('nav-settings')).toHaveAttribute('aria-label', 'Settings');
});

test('the top bar has the full screen button and no window buttons of its own', async ({ page }) => {
  const full = page.getByTestId('toggle-fullscreen');
  await expect(full).toHaveAttribute('data-tip', 'Full screen (F11)');
  await expect(page.getByTestId('minimize-window')).toHaveCount(0);
  await expect(page.getByTestId('close-window')).toHaveCount(0);
  await page.locator('header.topbar').screenshot({ path: 'docs/screenshots/94-topbar.png' });
  await page.keyboard.press('F11');
  await expect(full).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('F11');
  await expect(full).toHaveAttribute('aria-pressed', 'false');
});

test.describe('touch', () => {
  const { viewport, hasTouch, isMobile } = devices['iPhone 13'];
  test.use({ viewport, hasTouch, isMobile });
  test('no tooltips', async ({ page }) => {
    await page.clock.install();
    await page.getByTestId('nav-settings').hover();
    await page.clock.runFor(1000);
    await expect(tooltip(page)).toHaveCount(0);
  });
});
