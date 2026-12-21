import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockEngine, mockExplorerTable, mockNetwork, playLearnLine } from './helpers';
import { explorerAnswers, stat } from '../unit/mockExplorer';
import type { ExplorerTable } from '../unit/mockExplorer';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
});

/** The user's white openings as the app keeps them, with their line counts and learned lines. */
async function whiteOpenings(page: Page) {
  return page.evaluate(async () => {
    const z = (
      window as unknown as {
        __repmaster: {
          repos: {
            openings: {
              list(): Promise<{ id: number; name: string; color: string }[]>;
              getTree(id: number, color: 'white'): Promise<{ nodes: { children: number[] }[] } | undefined>;
              learnedLines(id: number): Promise<Set<number>>;
            };
          };
        };
      }
    ).__repmaster;
    const rows = (await z.repos.openings.list()).filter((r) => r.color === 'white');
    const out: { id: number; name: string; nodes: number; leaves: number; learned: number[] }[] = [];
    for (const r of rows) {
      const tree = (await z.repos.openings.getTree(r.id, 'white'))!;
      out.push({
        id: r.id,
        name: r.name,
        nodes: tree.nodes.length,
        leaves: tree.nodes.filter((n) => n.children.length === 0).length,
        learned: [...(await z.repos.openings.learnedLines(r.id))].sort((a, b) => a - b),
      });
    }
    return out;
  });
}

// ---------------------------------------------------------------- a London System the user already has

/** Five moves: the line the user learns (Be2 as the move of the main line). */
const LONDON_FIRST = '1. d4 d5 2. Bf4 Nf6 3. e3 g6 4. Nf3 Bg7 5. Be2 *';
/** The same opening with another reply after 3.e3 (e6), and a second move for the user after 4.Nf3 Bd6: c4 set aside, Nf3 new. */
const LONDON_SECOND = '1. d4 d5 2. Bf4 Nf6 3. e3 e6 4. Nf3 ( 4. c4 ) 4... Bd6 *';

test('a study that is the same opening as a London System the user has: the choice, then "add", one opening with the new lines and the learned ones still learned', async ({ page }) => {
  await mockEngine(page, { byFen: {} });
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(LONDON_FIRST);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await playLearnLine(page, 'white');
  await expect(page.getByTestId('line-done')).toBeVisible();
  const before = await whiteOpenings(page);
  expect(before).toHaveLength(1);
  expect(before[0]!.learned).toHaveLength(1);

  // the second study: the app asks before anything is saved
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(LONDON_SECOND);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await expect(page.getByTestId('dup-choice')).toBeVisible();
  await expect(page.getByTestId('dup-lead')).toContainText('You already have');
  await expect(page.getByTestId('dup-lead')).toContainText('as white');
  expect(await whiteOpenings(page)).toHaveLength(1); // nothing saved yet
  await page.screenshot({ path: 'docs/screenshots/47-duplicate-choice-import.png' });

  // "Add": the new lines go into the opening the user has
  await page.getByTestId('dup-merge').check();
  await page.getByTestId('dup-confirm').click();
  await expect(page.getByTestId('merge-receipt-line')).toHaveText(/^1 new move added to .+, 1 set aside\.$/);
  await page.screenshot({ path: 'docs/screenshots/48-merge-receipt-import.png' });
  await page.getByTestId('merge-receipt-continue').click();
  await continueAfterImport(page);

  const after = await whiteOpenings(page);
  expect(after).toHaveLength(1);
  expect(after[0]!.id).toBe(before[0]!.id);
  expect(after[0]!.nodes).toBeGreaterThan(before[0]!.nodes);
  expect(after[0]!.leaves).toBeGreaterThan(before[0]!.leaves);
  // what was learned is still learned
  expect(after[0]!.learned).toEqual(before[0]!.learned);
});

// ---------------------------------------------------------------- the same, with an opening the guide built

const EARLY = { e4: [stat('e5', 1000)], 'e4 e5 Nf3': [stat('Nc6', 1000)] };
const ITALIAN = 'e4 e5 Nf3 Nc6 Bc4';
const table: ExplorerTable = {
  tail: 0,
  lichess: {
    ...EARLY,
    [ITALIAN]: [stat('Bc5', 600), stat('Nf6', 400)],
    [`${ITALIAN} Bc5 c3`]: [stat('Nf6', 500), stat('d6', 300), stat('Qe7', 100), stat('a6', 100)],
  },
  masters: {
    [`${ITALIAN} Bc5`]: [stat('c3', 400), stat('b4', 100)],
    [`${ITALIAN} Nf6`]: [stat('d3', 300), stat('d4', 50)],
    [`${ITALIAN} Bc5 c3 Nf6`]: [stat('d4', 90)],
    [`${ITALIAN} Bc5 c3 d6`]: [stat('d4', 100)],
  },
};

/** An Italian as white: the user's 4.d3 is new under 3...Nf6, and the 4.d3 after 3...Bc5 is the user's own move the built one does not have. */
/** A new line under 3...Nf6: 4.d3 is in the built one, the reply 4...d6 and 5.c3 are not. */
const ITALIAN_OTHER = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 ( 3... Nf6 4. d3 d6 5. c3 ) 4. c3 *';

test('a built repertoire and a study that is the same opening: the choice, then the study is added to the built one', async ({ page }) => {
  await mockExplorerTable(page, explorerAnswers(table));
  await mockEngine(page, { byFen: {} });
  await page.goto('/');
  await page.getByTestId('search').fill('italian game');
  await page.getByTestId('search-results').getByText('Italian Game', { exact: true }).first().click();
  await page.getByTestId('color-white').click();
  await page.getByTestId('build-btn').click();
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-next').click();
  await page.getByTestId('build-login-btn').click();
  await page.getByTestId('sync-no').click(); // "Not now": the app asks once after signing in, and the user answers it
  await expect(page.getByTestId('build-go')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('build-go').click();
  await expect(page.getByTestId('build-preview')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('build-name').fill('My Italian');
  await page.getByTestId('build-save').click();
  await expect(page.getByTestId('learn-board')).toBeVisible();
  const before = await whiteOpenings(page);
  expect(before).toHaveLength(1);

  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(ITALIAN_OTHER);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await expect(page.getByTestId('dup-lead')).toContainText('My Italian');
  await page.screenshot({ path: 'docs/screenshots/44-duplicate-choice-built.png' });
  await page.getByTestId('dup-merge').check();
  await page.getByTestId('dup-confirm').click();
  await expect(page.getByTestId('merge-receipt-line')).toHaveText('1 new move added to My Italian.');
  await page.screenshot({ path: 'docs/screenshots/45-merge-receipt-built.png' });
  await page.getByTestId('merge-receipt-continue').click();
  await continueAfterImport(page);

  const after = await whiteOpenings(page);
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ id: before[0]!.id, name: 'My Italian' });
  // the reply 4...d6 and the new move 5.c3 are the only additions; the line goes on from the old end
  expect(after[0]!.nodes).toBe(before[0]!.nodes + 2);
  expect(after[0]!.learned).toEqual(before[0]!.learned);
});

/** Home (or the search, when it is on screen), Italian Game as white, the guide through its steps to the preview. */
async function italianToPreview(page: Page) {
  if (!(await page.getByTestId('search').isVisible())) await page.getByTestId('nav-home').click();
  await page.getByTestId('search').fill('italian game');
  await page.getByTestId('search-results').getByText('Italian Game', { exact: true }).first().click();
  await page.getByTestId('color-white').click();
  await page.getByTestId('build-btn').click();
  for (let step = 2; step <= 4; step++) {
    await page.getByTestId('build-next').click();
    await expect(page.getByTestId('build-guide')).toHaveAttribute('data-step', String(step));
  }
  if (await page.getByTestId('build-login-btn').isVisible()) {
    await page.getByTestId('build-login-btn').click();
    await page.getByTestId('sync-no').click(); // "Not now": the app asks once after signing in, and the user answers it
  }
  await expect(page.getByTestId('build-go')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('build-go').click();
  await expect(page.getByTestId('build-preview')).toBeVisible({ timeout: 30_000 });
}

test('a built repertoire saved again for the same opening: asked before it is saved, then it is added to the one the user has', async ({ page }) => {
  await mockExplorerTable(page, explorerAnswers(table));
  await mockEngine(page, { byFen: {} });
  await page.goto('/');
  await italianToPreview(page);
  await page.getByTestId('build-name').fill('My Italian');
  await page.getByTestId('build-save').click();
  await expect(page.getByTestId('learn-board')).toBeVisible();
  const before = await whiteOpenings(page);
  expect(before).toHaveLength(1);

  // the same build again: the same moves, so nothing is new, but the app still asks before it saves
  await italianToPreview(page);
  await page.getByTestId('build-save').click();
  await expect(page.getByTestId('dup-item')).toHaveAttribute('data-kinship', 'same');
  await expect(page.getByTestId('dup-lead')).toContainText('My Italian');
  await page.screenshot({ path: 'docs/screenshots/49-duplicate-choice-build-again.png' });
  await page.getByTestId('dup-merge').check();
  await page.getByTestId('dup-confirm').click();
  await expect(page.getByTestId('merge-receipt-line')).toHaveText('Everything was already in My Italian.');
  await page.getByTestId('merge-receipt-continue').click();
  await expect(page.getByTestId('learn-board')).toBeVisible();
  expect(await whiteOpenings(page)).toEqual(before);
});

const COLLE = '1. d4 d5 2. Nf3 Nf6 3. e3 g6 4. Bd3 Bg7 *';

test('a Colle System line next to the London System the user has: related, so a separate opening is the one recommended', async ({ page }) => {
  await mockEngine(page, { byFen: {} });
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(LONDON_FIRST);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();

  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(COLLE);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await expect(page.getByTestId('dup-item')).toHaveAttribute('data-kinship', 'related');
  await expect(page.getByTestId('dup-lead')).toContainText('You already have');
  await expect(page.getByTestId('dup-lead')).toContainText('This is');
  await expect(page.getByTestId('dup-lead')).toContainText('Colle System');
  await expect(page.getByTestId('dup-lead')).toContainText('belongs to the same family');
  // the separate opening is the first choice and the recommended one
  await expect(page.locator('[data-testid="dup-item"] .choice input').first()).toHaveAttribute('data-testid', 'dup-separate');
  await expect(page.locator('[data-testid="dup-item"] .choice').first()).toContainText('Recommended');
  await page.screenshot({ path: 'docs/screenshots/50-duplicate-choice-related.png' });

  await page.getByTestId('dup-separate').check();
  await page.getByTestId('dup-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
  const rows = await whiteOpenings(page);
  expect(rows).toHaveLength(2);
  expect(new Set(rows.map((r) => r.name)).size).toBe(2);
});
