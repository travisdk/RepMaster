import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

type Hook = { repos: { openings: { list(): Promise<{ id: number; name: string }[]>; rename(id: number, name: string): Promise<void> } }; bump(): void };

/** An opening for Black with these moves, given a name that says something else, and opened on its page. */
async function misnamed(page: Page, pgn: string) {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(pgn);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await page.evaluate(async () => {
    const hook = (window as unknown as { __repmaster: Hook }).__repmaster;
    await hook.repos.openings.rename((await hook.repos.openings.list())[0]!.id, 'Indian Defense');
    hook.bump();
  });
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-black').getByText('Indian Defense').click();
  await expect(page.getByTestId('opening-board')).toBeVisible();
}

test('a name that does not fit the moves is pointed out, and renaming is one click', async ({ page }) => {
  await misnamed(page, '1. e4 c5 2. Nf3 d6');
  const notice = page.getByTestId('name-notice');
  await expect(notice).toContainText('The name is Indian Defense, but the moves are Sicilian Defense');
  await expect(page.getByTestId('name-split')).toHaveCount(0);
  await page.getByTestId('name-rename').click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sicilian Defense');
});

test('a tree with two first moves can be split into two openings', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await misnamed(page, '1. d4 (1. e4 c5 2. Nf3 d6) 1... Nf6 2. c4 e6');
  await expect(page.getByTestId('name-notice')).toContainText('there are also lines against 1.e4');
  await page.screenshot({ path: 'docs/screenshots/82-opening-name-notice.png' });
  await expect(page.getByTestId('name-rename')).toHaveCount(0);
  await page.getByTestId('name-split').click();
  await expect(page.getByTestId('name-notice')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Indian Defense');
  await page.getByTestId('nav-repertoire').click();
  await expect(page.getByTestId('rep-black')).toContainText('Indian Defense');
  await expect(page.getByTestId('rep-black')).toContainText('Sicilian Defense');
});
