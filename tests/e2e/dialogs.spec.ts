import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, expectDialog, mockNetwork } from './helpers';

// The shared dialog, and the places that have no spec of their own for what they open.

async function analysis(page: Page) {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  await expect(page.getByTestId('analysis-board')).toBeVisible();
}

const focusInside = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));

test('focus goes in, stays in and comes back; Escape, ✕ and a press outside close', async ({ page }) => {
  await analysis(page);
  const button = page.getByTestId('new-position');
  const dialog = page.getByTestId('new-panel');

  await button.click();
  await expectDialog(page, 'new-panel');
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(page.getByTestId('new-input')).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInside(page)).toBe(true);
  }
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');

  await button.click();
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);

  await button.click();
  await page.getByTestId('dialog-x').click();
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('something typed: closing asks first, Cancel does not', async ({ page }) => {
  await analysis(page);
  const dialog = page.getByTestId('new-panel');
  await page.getByTestId('new-position').click();
  await page.getByTestId('new-input').fill('1. e4');

  await page.mouse.click(5, 5);
  await expect(page.getByTestId('dialog-discard-ask')).toBeVisible();
  await page.getByTestId('dialog-keep').click();
  await expect(page.getByTestId('new-input')).toHaveValue('1. e4');

  await page.getByTestId('dialog-x').click();
  await expect(page.getByTestId('dialog-discard-ask')).toBeVisible();
  await page.keyboard.press('Escape'); // answers the question: nothing is lost
  await expect(page.getByTestId('dialog-discard-ask')).toHaveCount(0);

  await page.getByTestId('dialog-x').click();
  await page.getByTestId('dialog-discard').click();
  await expect(dialog).toHaveCount(0);

  await page.getByTestId('new-position').click();
  await expect(page.getByTestId('new-input')).toHaveValue('');
  await page.getByTestId('new-input').fill('1. e4');
  await page.getByTestId('dialog-cancel').click();
  await expect(dialog).toHaveCount(0);
});

test("a narrow window: a sheet at the bottom, and Android's back closes it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('search').fill('najdorf');
  await page.getByTestId('search').press('Enter');
  await page.getByTestId('analyse-position').click();
  await page.getByTestId('new-position').click();
  await expectDialog(page, 'new-panel');
  const box = (await page.getByTestId('new-panel').boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(390);
  expect(Math.round(box.y + box.height)).toBe(844);
  expect(await page.evaluate(() => (window as unknown as { __repmasterBack: () => boolean }).__repmasterBack())).toBe(true);
  await expect(page.getByTestId('new-panel')).toHaveCount(0);
  await expect(page.getByTestId('analysis-board')).toBeVisible();
});

test('a new group from the menu, and its name changed', async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('new-group-open').click();
  await expectDialog(page, 'new-group');
  await page.getByTestId('group-name').fill('My lines');
  await page.getByTestId('group-create').click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('My lines');

  await page.getByTestId('opening-place').click();
  await expectDialog(page, 'place-dialog');
  await page.getByTestId('rename-input').fill('Other lines');
  await page.getByTestId('rename-save').click();
  await expect(page.getByTestId('place-dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Other lines');

  await page.getByTestId('remove-opening').click();
  await expectDialog(page, 'remove-dialog');
  await page.getByTestId('confirm-remove').click();
  await expect(page.getByTestId('rep-white')).not.toContainText('Other lines');
});

test('following an author', async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('follow-open').click();
  await expectDialog(page, 'follow-dialog');
  await page.getByTestId('follow-input').fill('not a name');
  await page.getByTestId('follow-add').click();
  await expect(page.getByTestId('follow-dialog')).toContainText(/username/i);
  await page.getByTestId('follow-input').fill('testauthor');
  await page.getByTestId('follow-add').click();
  await expect(page.getByTestId('follow-dialog')).toHaveCount(0);
  await expect(page.getByTestId('authors')).toContainText('testauthor');
});

test('choosing a backup to restore', async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('lichess-section')).toBeVisible();
  // Settings shows backups in the app only, and the list of files comes from the app's own side: the page is told
  // it is the app once Settings is open, and any change there draws it again
  await page.evaluate(() => {
    const list = [{ name: 'repmaster-backup.zip', size: 2048, modified: 1_700_000_000 }];
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = { invoke: async (cmd: string) => (cmd === 'list_backups' ? list : null), transformCallback: () => 0 };
  });
  await page.getByTestId('look-dark').click();
  await page.getByTestId('restore-open').click();
  await expectDialog(page, 'restore-dialog');
  await page.getByTestId('restore-choose').click();
  await expectDialog(page, 'restore-confirm');
  await expect(page.getByTestId('restore-go')).toBeVisible();
  await page.getByTestId('restore-cancel').click();
  await expect(page.getByTestId('restore-confirm')).toHaveCount(0);
});

test('deleting a saved game asks at the button', async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. e4 e5 *');
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await page.getByTestId('nav-play').click();
  await page.getByTestId('play-start').click();
  await page.getByTestId('play-resign').click();
  await expectDialog(page, 'play-resign-ask');
  await page.getByTestId('play-resign-yes').click();
  await page.getByTestId('nav-games').click();
  await page.getByTestId('game-delete').click();
  await expectDialog(page, 'game-delete-confirm');
  await page.getByTestId('game-delete-yes').click();
  await expect(page.getByTestId('game-row')).toHaveCount(0);
});

test('screenshots of three dialogs, light and dark, wide and narrow', async ({ page, browserName }) => {
  await analysis(page);
  for (const [width, height] of [[1920, 1080], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ['light', 'dark'] as const) {
      // the look is the app's own setting, not the system's
      await page.getByTestId('nav-settings').click();
      await page.getByTestId(`look-${theme}`).click();
      await page.getByTestId('back').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const [open, id, name] of [
        ['new-position', 'new-panel', 'position'],
        ['save-analysis', 'save-panel', 'save'],
        ['to-repertoire', 'rep-panel', 'repertoire'],
      ] as const) {
        await page.getByTestId(open).click();
        await expectDialog(page, id);
        // one set of pictures: WebKit's would be written over Chromium's, at another density
        if (browserName === 'chromium') await page.screenshot({ path: `docs/screenshots/91-dialog-${name}-${width}-${theme}.png` });
        await page.getByTestId('dialog-cancel').click();
      }
    }
  }
});
