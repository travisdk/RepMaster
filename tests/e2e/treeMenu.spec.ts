import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

const PGN = '1. e4 e5 2. Nf3 (2. Bc4 Nf6) (2. d4 exd4) (2. f4 exf4) 2... Nc6 3. Bb5 (3. Bc4 Bc5) (3. d4 exd4) 3... a6';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

async function openOpening(page: Page) {
  await page.goto('/');
  await page.getByTestId('nav-add').or(page.getByTestId('nav-more')).first().click();
  if (await page.getByTestId('nav-more-menu').isVisible()) await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(PGN);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  await page.getByTestId('nav-repertoire').or(page.getByTestId('nav-more')).first().click();
  if (await page.getByTestId('nav-more-menu').isVisible()) await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-black').getByTestId('opening-card').first().locator('.card-main').click();
  await expect(page.getByTestId('tree-bar')).toBeVisible();
}

const move = (page: Page, san: string) => page.locator(`[data-testid="nt-move"][data-san="${san}"]`).first();

/** The menu is wholly inside the window, and nothing lies over it. */
async function expectWholeMenu(page: Page) {
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const view = page.viewportSize()!;
  const inside = async () => {
    const b = (await menu.boundingBox())!;
    return b.x >= 0 && b.y >= 0 && b.x + b.width <= view.width && b.y + b.height <= view.height;
  };
  await expect.poll(inside).toBe(true);
  for (const item of await menu.locator('[role="menuitem"]:enabled').all()) await item.click({ trial: true });
}

for (const [width, height] of [
  [1180, 800],
  [390, 844],
] as const) {
  test(`${width} x ${height}: the menu at the move, a right click, and the Delete key`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openOpening(page);
    if (width === 1180) {
      // the board, the actions and the tree are in the window together, without scrolling the page
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      for (const id of ['opening-board', 'tree-delete', 'notation-tree']) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
    }

    // only the selected move has the button
    await move(page, 'Nc6').click();
    await expect(page.getByTestId('nt-menu')).toHaveCount(1);
    await page.getByTestId('nt-menu').click();
    await expectWholeMenu(page);
    await page.screenshot({ path: `docs/screenshots/${width === 1180 ? '83-tree-menu-1180' : '84-tree-menu-390'}.png` });
    await page.getByRole('menuitem', { name: 'Set aside' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(move(page, 'a6')).toHaveAttribute('data-status', 'parked');

    // a right click selects that move and opens the menu at it
    await move(page, 'Nf3').click({ button: 'right' });
    await expect(move(page, 'Nf3')).toHaveAttribute('aria-selected', 'true');
    await expectWholeMenu(page);
    const at = (await move(page, 'Nf3').boundingBox())!;
    const box = (await page.getByRole('menu').boundingBox())!;
    expect(Math.min(Math.abs(box.y - (at.y + at.height)), Math.abs(at.y - (box.y + box.height)))).toBeLessThan(12);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(move(page, 'Nf3')).toBeFocused();

    // Shift+F10, the arrow keys and Enter
    await page.keyboard.press('Shift+F10');
    await expect(page.getByTestId('menu-learn')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    // the next item that can be chosen: "Train this branch" is disabled (nothing is learned yet) and is passed over
    await expect(page.getByTestId('menu-train')).toBeDisabled();
    await expect(page.getByTestId('menu-park')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByTestId('play-from-here')).toBeFocused();
    await page.keyboard.press('Escape');

    // a click outside closes it
    await move(page, 'Nf3').click({ button: 'right' });
    await page.getByRole('heading', { level: 1 }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);

    for (const key of ['Delete', 'Backspace']) {
      await move(page, 'Nf3').click();
      await move(page, 'Nf3').press(key);
      await expect(page.getByTestId('tree-delete-ask')).toContainText('Delete the branch from 2. Nf3?');
      await page.getByTestId('tree-delete-no').click();
      await expect(page.getByTestId('tree-delete-ask')).toHaveCount(0);
      await expect(move(page, 'Nf3')).toHaveCount(1);
    }
  });
}
