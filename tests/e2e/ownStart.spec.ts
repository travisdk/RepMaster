import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockEngine, mockExplorerTable, mockNetwork, playExpected, playMove } from './helpers';
import { explorerAnswers, stat } from '../unit/mockExplorer';
import type { ExplorerTable } from '../unit/mockExplorer';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

// The user plays the London with 2.Bf4 at once, and wants 2.Bf4 against 1...Nf6 as well.
const LINE = 'd4 d5 Bf4';
const table: ExplorerTable = {
  tail: 0,
  lichess: {
    d4: [stat('d5', 600), stat('Nf6', 400)],
    [LINE]: [stat('Nf6', 500), stat('c5', 300)],
    'd4 Nf6 Bf4': [stat('d5', 500), stat('e6', 300)],
  },
  masters: {
    [`${LINE} Nf6`]: [stat('e3', 400)],
    [`${LINE} c5`]: [stat('e3', 400)],
    'd4 Nf6 Bf4 d5': [stat('e3', 400)],
    'd4 Nf6 Bf4 e6': [stat('e3', 400)],
  },
};

async function setup(page: Page) {
  await mockExplorerTable(page, explorerAnswers(table));
  await mockEngine(page, { byFen: {} });
}

/** Play 1.d4 d5 2.Bf4 on the board of the guide (both sides). */
async function playLine(page: Page) {
  await page.getByTestId('build-own').click();
  await expect(page.getByTestId('own-start')).toBeVisible();
  const board = async (from: string, to: string, n: number) => {
    await playMove(page, 'own-board', from, to);
    await expect(page.getByTestId('own-moves')).toHaveAttribute('data-count', String(n));
  };
  await board('d2', 'd4', 1);
  await board('d7', 'd5', 2);
  await board('c1', 'f4', 3);
  await expect(page.getByTestId('own-moves')).toHaveText('1. d4 d5 2. Bf4');
}

async function throughTheSteps(page: Page) {
  await page.getByTestId('build-next').click(); // level
  await page.getByTestId('build-next').click(); // coverage
  await page.getByTestId('build-next').click(); // starting point
  await page.getByTestId('build-login-btn').click();
  await expect(page.getByTestId('build-go')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('build-go').click();
  await expect(page.getByTestId('build-preview')).toBeVisible({ timeout: 30_000 });
}

/** The preview begins with 1.d4 d5 2.Bf4 and has a branch 1...Nf6 with 2.Bf4 again. */
async function checkPreview(page: Page) {
  const d4 = page.locator('[data-testid="tree-node"][data-san="d4"]').first();
  await expect(d4).toBeVisible();
  const below = (parent: ReturnType<Page['locator']>, san: string) => parent.locator(':scope > ul > li').filter({ has: page.locator(`:scope[data-san="${san}"]`) });
  const d5 = d4.locator(':scope > ul > [data-testid="tree-node"][data-san="d5"]');
  await expect(d5).toHaveCount(1);
  await expect(d5.locator(':scope > ul > [data-testid="tree-node"][data-san="Bf4"]')).toHaveCount(1);
  const nf6 = d4.locator(':scope > ul > [data-testid="tree-node"][data-san="Nf6"]');
  await expect(nf6).toHaveCount(1);
  await expect(nf6.locator(':scope > ul > [data-testid="tree-node"][data-san="Bf4"]')).toHaveCount(1);
  void below;
  // the user's own first moves cannot be removed from here
  await expect(d4.locator(':scope > [data-testid="tree-remove"]')).toHaveCount(0);
}

test('"Play the first moves yourself": 1.d4 d5 2.Bf4 as white, built with 1...Nf6 2.Bf4 as well, saved, and Learn starts with those moves', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('build-from-repertoire').click();
  await playLine(page);
  // the name is suggested from the last opening of the catalog on the way, and can be changed
  await expect(page.getByTestId('you-are-in')).not.toContainText('Not a named opening');
  const suggested = await page.getByTestId('own-name').inputValue();
  expect(suggested.length).toBeGreaterThan(3);
  await page.getByTestId('color-white').click();
  await page.screenshot({ path: 'docs/screenshots/61-build-own-start-1180.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/62-build-own-start-390.png' });
  await page.setViewportSize({ width: 1180, height: 800 });

  await page.getByTestId('build-next').click(); // level
  await page.getByTestId('build-next').click(); // coverage: the choice is on by default
  await expect(page.getByTestId('deviations')).toBeChecked();
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-login-btn').click();
  // once signed in, the offer to fetch the user's games covers the page: answer it first
  await expect(page.getByTestId('sync-prompt')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('sync-no').click();
  await expect(page.getByTestId('build-go')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('build-go').click();
  await expect(page.getByTestId('build-preview')).toBeVisible({ timeout: 30_000 });
  await checkPreview(page);
  await page.screenshot({ path: 'docs/screenshots/63-build-own-preview-1180.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/64-build-own-preview-390.png' });
  await page.setViewportSize({ width: 1180, height: 800 });

  await page.getByTestId('build-name').fill('My London');
  await page.getByTestId('build-save').click();
  // Learn starts with the moves of the line
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  // the lesson walks through the moves of the line: I am asked for 1.d4, the opponent answers d5, and I am asked for 2.Bf4
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
  await playExpected(page);
  await expect(page.getByTestId('learn-moves')).toContainText('d5');
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
  await playExpected(page);
  await expect(page.getByTestId('learn-moves')).toContainText('Bf4');
  await expect(page.getByTestId('learn-moves')).toContainText('d4');
});

test('"Build a repertoire from here" in Analysis: the moves on the board and the side the board shows', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  await expect(page.getByTestId('build-from-here')).toBeDisabled(); // no moves yet
  for (const [from, to] of [['d2', 'd4'], ['d7', 'd5'], ['c1', 'f4']] as const) {
    const n = await page.getByTestId('an-move').count();
    await playMove(page, 'analysis-board', from, to);
    await expect(page.getByTestId('an-move')).toHaveCount(n + 1);
  }
  await page.getByTestId('build-from-here').click();
  await expect(page.getByTestId('own-start')).toBeVisible();
  await expect(page.getByTestId('own-moves')).toHaveText('1. d4 d5 2. Bf4');
  await expect(page.getByTestId('color-white')).toHaveAttribute('aria-pressed', 'true');
  await throughTheSteps(page);
  await checkPreview(page);
});

test('with the choice off, only what comes after 2.Bf4 is built', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('build-from-repertoire').click();
  await playLine(page);
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-next').click();
  await page.getByTestId('deviations').uncheck();
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-login-btn').click();
  await expect(page.getByTestId('build-go')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('build-go').click();
  await expect(page.getByTestId('build-preview')).toBeVisible({ timeout: 30_000 });
  // the tree starts after 2.Bf4: 2...Nf6 and 2...c5, and nothing from 1...Nf6
  await expect(page.locator('[data-testid="tree-node"][data-san="e3"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="tree-node"][data-san="d4"]')).toHaveCount(0);
});

test('a second build of the same first moves asks "add to" or "save separately", with the first one\'s name', async ({ page }) => {
  await setup(page);
  await page.goto('/');
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('build-from-repertoire').click();
  await playLine(page);
  await throughTheSteps(page);
  await page.getByTestId('build-name').fill('My London');
  await page.getByTestId('build-save').click();
  await expect(page.getByTestId('learn-board')).toBeVisible();

  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('build-from-repertoire').click();
  await playLine(page);
  for (let i = 0; i < 3; i++) await page.getByTestId('build-next').click();
  await page.getByTestId('build-go').click();
  await expect(page.getByTestId('build-preview')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('build-save').click();
  await expect(page.getByTestId('dup-lead')).toContainText('My London');
  await expect(page.getByTestId('dup-merge')).toBeVisible();
  await expect(page.getByTestId('dup-separate')).toBeVisible();
  // separately: a second opening, with a name of its own
  await page.getByTestId('dup-separate').check();
  await page.getByTestId('dup-confirm').click();
  await expect(page.getByTestId('learn-board')).toBeVisible();
});
