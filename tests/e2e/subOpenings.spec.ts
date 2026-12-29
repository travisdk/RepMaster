import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseSide, continueAfterImport, mockEngine, mockNetwork, playExpected, playLearnLine, playMove, expectDialog } from './helpers';

const ACCELERATED = '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3 Bg7 *';
const HYPER = '1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Bg7 5. Nc3 Nc6 *';
/** Black's moves in the two lines, as squares. */
const SQUARES: Record<string, [string, string]> = { c5: ['c7', 'c5'], Nc6: ['b8', 'c6'], g6: ['g7', 'g6'], cxd4: ['c5', 'd4'], Bg7: ['f8', 'g7'] };

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  await mockEngine(page, { byFen: {} });
});

async function add(page: Page, pgn: string) {
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill(pgn);
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'black');
  await page.getByTestId('add-confirm').click();
}

async function addAccelerated(page: Page) {
  await page.goto('/');
  await add(page, ACCELERATED);
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();
}

const rows = <T>(page: Page, sql: string) =>
  page.evaluate((q) => (window as unknown as { __repmaster: { repos: { db: { select(sql: string): Promise<unknown[]> } } } }).__repmaster.repos.db.select(q), sql) as Promise<T[]>;

/** Screenshots of one screen at the desktop and the phone size. */
async function shots(page: Page, name: string, show?: string) {
  const size = page.viewportSize()!;
  for (const [width, height] of [[1920, 1080], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    if (show) await page.getByTestId(show).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `docs/screenshots/${name}-${width}.png` });
  }
  await page.setViewportSize(size);
}

test('a second variation is saved as a sub-opening: a group with two, "All" trains both with their names, and each keeps its own move', async ({ page }) => {
  await addAccelerated(page);
  await add(page, HYPER);
  await expect(page.getByTestId('dup-choice')).toBeVisible();
  await page.getByTestId('dup-merge').check();
  await expect(page.getByTestId('conflict')).toHaveCount(1);
  await expect(page.getByTestId('conflict-text')).toHaveText('Your repertoire plays 2…Nc6. The new one plays 2…g6.');
  await expect(page.getByTestId('conflict-keep')).toBeChecked();
  await page.getByTestId('conflict-sub').check();
  await expect(page.getByTestId('conflict-sub-name')).toHaveValue('Sicilian Defense: Hyperaccelerated Dragon');
  await shots(page, '96-merge-conflicts', 'conflicts');
  await page.getByTestId('dup-confirm').click();
  await expect(page.getByTestId('merge-receipt-sub')).toHaveText('Saved as the sub-opening Sicilian Defense: Hyperaccelerated Dragon under Sicilian Defense.');
  await page.getByTestId('merge-receipt-continue').click();

  // Learn in the new sub-opening plays 2…g6
  await expect(page.getByTestId('learn-board')).toBeVisible();
  await playExpected(page, 'black'); // 1…c5
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-phase', 'waiting');
  await expect(page.getByTestId('learn-prompt')).toHaveAttribute('data-expected', 'g7g6');

  // the repertoire: one card for the group, its two sub-openings folded away
  await page.getByTestId('nav-repertoire').click();
  await expect(page.getByTestId('family')).toHaveCount(1);
  await expect(page.getByTestId('sub-toggle')).toContainText('2 sub-openings');
  await page.getByTestId('sub-toggle').click();
  await expect(page.locator('.sub-cards .opening-card')).toHaveCount(2);
  await shots(page, '95-repertoire-subopenings');

  // the group's page: "All" first, then the two
  await page.locator('.family > .opening-card').getByRole('button', { name: 'Sicilian Defense', exact: true }).click();
  await expect(page.getByTestId('family-tab')).toHaveText(['All', /Accelerated Dragon/, /Hyperaccelerated/]);
  await expect(page.getByTestId('sub-row')).toHaveCount(2);
  await shots(page, '97-parent-opening');

  // Learn "All": the one sub-opening after the other, each named
  await page.getByTestId('phase-learn').click();
  await expect(page.getByTestId('sub-tag')).toContainText('Accelerated Dragon');
  await playLearnLine(page, 'black');
  await page.getByRole('button', { name: /Next sub-opening/ }).click();
  await expect(page.getByTestId('sub-tag')).toContainText('Hyperaccelerated');
  await playLearnLine(page, 'black');

  await page.getByTestId('nav-repertoire').click();
  await page.locator('.family > .opening-card').getByRole('button', { name: 'Sicilian Defense', exact: true }).click();

  // Train "All": every line names its sub-opening, and both are asked
  await page.getByTestId('phase-drill').click();
  const seen = new Set<string>();
  const prompt = page.getByTestId('drill-prompt');
  let shot = false;
  for (let guard = 0; guard < 400 && seen.size < 2; guard++) {
    if ((await prompt.getAttribute('data-phase')) !== 'ask') {
      await page.waitForTimeout(50);
      continue;
    }
    const san = (await prompt.getAttribute('data-expected'))!;
    const tag = (await page.getByTestId('sub-tag').textContent())!;
    seen.add(tag);
    if (!shot) {
      await shots(page, '98-drill-subopening');
      shot = true;
    }
    const before = await page.getByTestId('drill-board').getAttribute('data-fen');
    await playMove(page, 'drill-board', ...SQUARES[san]!, 'black');
    await expect(page.getByTestId('drill-board')).not.toHaveAttribute('data-fen', before!);
  }
  expect([...seen].sort()).toEqual([expect.stringContaining('Accelerated Dragon'), expect.stringContaining('Hyperaccelerated')]);
});

test('a move set aside can be played instead from the tree, and the earlier branch comes back with its progress', async ({ page }) => {
  await addAccelerated(page);
  await add(page, HYPER);
  await page.getByTestId('dup-merge').check();
  await page.getByTestId('dup-confirm').click(); // "keep mine" is the default
  await page.getByTestId('merge-receipt-continue').click();

  // learned moves of the chosen branch
  const [opening] = await rows<{ id: number }>(page, 'SELECT id FROM user_opening');
  await page.evaluate(async (id) => {
    const { repos } = (window as unknown as { __repmaster: { repos: { db: { select(sql: string): Promise<{ idx: number }[]>; execute(sql: string): Promise<unknown> }; cards: { ensureCards(o: number, n: number[], now: number): Promise<unknown> } } } }).__repmaster;
    const nodes = await repos.db.select(`SELECT idx FROM move_node WHERE user_opening_id = ${id} AND is_user_move = 1 AND main = 1 AND idx > 0`);
    await repos.cards.ensureCards(id, nodes.map((n) => n.idx), Date.now());
    await repos.db.execute(`UPDATE review_card SET reps = 4, state = 2 WHERE user_opening_id = ${id}`);
  }, opening!.id);
  const progress = () => rows<{ san: string; reps: number; main: number }>(page, `SELECT n.san, c.reps, n.main FROM move_node n JOIN review_card c ON c.user_opening_id = n.user_opening_id AND c.node_idx = n.idx WHERE n.ply = 4 ORDER BY n.san`);

  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('opening-card').getByRole('button', { name: /Sicilian/ }).first().click();
  await expect(page.getByTestId('others-note')).toContainText('1 alternative move is switched off.');
  await page.getByTestId('others-show').click();
  await expect(page.getByTestId('aside-why')).toHaveText('Set aside because you play 2…Nc6 here.');
  await page.getByTestId('tree-play-instead').click();
  await expect.poll(progress).toEqual([
    { san: 'Nc6', reps: 4, main: 0 },
    { san: 'g6', reps: 0, main: 1 },
  ]);

  // and back: the first branch is trained again with what was learned before
  await page.getByTestId('others-show').click();
  await expect(page.getByTestId('aside-why')).toHaveText('Set aside because you play 2…g6 here.');
  await page.getByTestId('tree-play-instead').click();
  await expect.poll(progress).toEqual([
    { san: 'Nc6', reps: 4, main: 1 },
    { san: 'g6', reps: 0, main: 0 },
  ]);

  // the set-aside branch can be moved out into a sub-opening of its own
  await page.getByTestId('others-show').click();
  await page.getByTestId('tree-move-sub').click();
  await expectDialog(page, 'move-sub-ask');
  await expect(page.getByTestId('move-sub-name')).toHaveValue('Sicilian Defense: Hyperaccelerated Dragon');
  await page.getByTestId('move-sub-yes').click();
  // the opening keeps its own moves and is now the parent: "All" and the new one
  await expect(page.getByTestId('family-tab')).toHaveText(['All', 'Sicilian Defense: Hyperaccelerated Dragon']);
});
