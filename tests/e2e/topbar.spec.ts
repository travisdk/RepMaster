import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockNetwork } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

const ITEMS = ['home', 'repertoire', 'analysis', 'play', 'games', 'add', 'problems'] as const;

/** Every control in the top bar sits on the same line as the brand. */
async function expectOneLine(page: Page) {
  const bar = page.locator('header.topbar');
  const box = (await bar.boundingBox())!;
  expect(box.height, "one row high (two rows are about 115)").toBeLessThan(90);
  const brand = (await page.locator('header.topbar .brand').boundingBox())!;
  const middle = brand.y + brand.height / 2;
  for (const el of await page.locator('header.topbar > *:visible, header.topbar nav > .nav-item, header.topbar nav .more').all()) {
    const b = await el.boundingBox();
    if (!b || b.height === 0) continue;
    expect(Math.abs(b.y + b.height / 2 - middle), 'on the line of the brand').toBeLessThan(box.height / 2);
  }
  // nothing runs out of the window
  const right = page.viewportSize()!.width;
  for (const el of await page.locator('header.topbar > *:visible').all()) {
    const b = await el.boundingBox();
    if (b && b.width > 0) expect(b.x + b.width).toBeLessThanOrEqual(right + 1);
  }
}

/** Go to a screen from the menu, opening "More" first when the item is in it. */
async function open(page: Page, name: string) {
  const direct = page.getByTestId(`nav-${name}`);
  if (!(await direct.isVisible())) await page.getByTestId('nav-more').click();
  await page.getByTestId(`nav-${name}`).click();
}

for (const width of [1180, 1024]) {
  test(`the top bar is one line at ${width} px, and every item can be reached`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByTestId('nav-settings')).toBeVisible();
    await expectOneLine(page);
    for (const name of ITEMS) {
      await open(page, name);
      // the Back button is in the bar now: still one line
      await expectOneLine(page);
      const active = await page.locator('header.topbar .nav-item.active').count();
      expect(active, `${name} is marked as the current screen`).toBeGreaterThan(0);
    }
    // the gear is the last control before the window buttons, and shows when it is the current screen
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('nav-settings')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('nav-settings')).toHaveAttribute('aria-label', 'Settings');
    await expect(page.getByTestId('nav-settings')).toHaveAttribute('title', 'Settings');
    await expectOneLine(page);
  });
}

test('a narrow window collects the least used items in "More", and the current one marks it', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto('/');
  await expect(page.getByTestId('nav-more')).toBeVisible();
  await expect(page.getByTestId('nav-problems')).toHaveCount(0);
  await page.getByTestId('nav-more').click();
  await expect(page.getByTestId('nav-more-menu')).toBeVisible();
  await page.getByTestId('nav-problems').click();
  await expect(page.getByTestId('nav-more-menu')).toHaveCount(0);
  await expect(page.getByTestId('nav-more')).toHaveClass(/active/);
  // wider again: everything is back in the bar
  await page.setViewportSize({ width: 1500, height: 800 });
  await expect(page.getByTestId('nav-more')).toHaveCount(0);
  await expect(page.getByTestId('nav-problems')).toBeVisible();
  await expectOneLine(page);
});

test('the top bar is exactly as high on every screen, with or without the Back button', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/');
  const heights = new Set<number>();
  const bar = page.locator('header.topbar');
  heights.add(Math.round((await bar.boundingBox())!.height));
  for (const name of ['repertoire', 'analysis', 'play', 'games', 'add', 'settings']) {
    await open(page, name);
    await expect(page.getByTestId('back')).toBeVisible();
    heights.add(Math.round((await bar.boundingBox())!.height));
  }
  await page.getByTestId('nav-home').click();
  heights.add(Math.round((await bar.boundingBox())!.height));
  expect([...heights], 'one height only').toHaveLength(1);
});

/** The controls of the top bar that are on screen, with their boxes: the logo, the items, "More", Back and the gear. */
async function barControls(page: Page) {
  const out: { name: string; x: number; y: number; width: number; height: number }[] = [];
  const els = page.locator('header.topbar .brand, header.topbar nav > .nav-item, header.topbar nav .more > button, header.topbar [data-testid="back"], header.topbar [data-testid="nav-settings"]');
  for (const el of await els.all()) {
    const b = await el.boundingBox();
    if (!b || b.width === 0 || b.height === 0) continue;
    out.push({ name: (await el.getAttribute('data-testid')) ?? (await el.getAttribute('class')) ?? 'control', ...b });
  }
  return out;
}

for (const width of [320, 390, 768, 1280]) {
  test(`${width} px: no control of the top bar overlaps another, and every menu item can be reached`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await expect(page.getByTestId('nav-settings')).toBeVisible();
    await page.getByTestId('nav-repertoire').or(page.getByTestId('nav-more')).first().click(); // a screen with the Back button in the bar
    if (await page.getByTestId('nav-more-menu').isVisible()) await page.getByTestId('nav-repertoire').click();
    await expect(page.getByTestId('back')).toBeVisible();

    const controls = await barControls(page);
    expect(controls.length, 'the bar has its controls').toBeGreaterThanOrEqual(4);
    for (const c of controls) {
      expect(c.x, `${c.name} starts inside the window`).toBeGreaterThanOrEqual(-0.5);
      expect(c.x + c.width, `${c.name} ends inside the window`).toBeLessThanOrEqual(width + 0.5);
    }
    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i]!;
        const b = controls[j]!;
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(overlapX > 0.5 && overlapY > 0.5, `${a.name} and ${b.name} do not overlap`).toBe(false);
      }
    }
    await expectOneLine(page);

    // every item is in the bar, or in "More", where it is inside the window
    for (const name of ITEMS) {
      const inBar = await page.locator(`header.topbar nav > [data-testid="nav-${name}"]`).count();
      if (inBar) {
        await expect(page.getByTestId(`nav-${name}`)).toBeVisible();
        continue;
      }
      await page.getByTestId('nav-more').click();
      const item = page.getByTestId('nav-more-menu').getByTestId(`nav-${name}`);
      await expect(item).toBeVisible();
      const b = (await item.boundingBox())!;
      expect(b.x, `${name} in More starts inside the window`).toBeGreaterThanOrEqual(-0.5);
      expect(b.x + b.width, `${name} in More ends inside the window`).toBeLessThanOrEqual(width + 0.5);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('nav-more-menu')).toHaveCount(0);
    }

    if (width === 390 || width === 320) await page.locator('header.topbar').screenshot({ path: `docs/screenshots/${width === 390 ? '72-topbar-390' : '73-topbar-320'}.png` });
  });
}
