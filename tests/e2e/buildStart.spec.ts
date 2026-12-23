import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockEngine, mockNetwork } from './helpers';

const chapter = (study: string, id: string, name: string, moves: string, orientation = 'white') =>
  `[Event "${study}: ${name}"]\n[ChapterName "${name}"]\n[ChapterURL "https://lichess.org/study/${study}/${id}"]\n[Orientation "${orientation}"]\n\n${moves} *\n`;

const OPENING = '1. e4 e5 2. Nf3 Nc6 3. Bc4';
const STUDIES: Record<string, { name: string; pgn: string }> = {
  ITALIANA: {
    name: 'Italian for White',
    pgn: [
      chapter('ITALIANA', 'chapter1', 'Quiet game', `${OPENING} Bc5 { The calm reply. } 4. c3 Nf6 (4... d6 5. d4) 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3`),
      chapter('ITALIANA', 'chapter2', 'Two Knights', `${OPENING} Nf6 4. d3`),
      chapter('ITALIANA', 'chapter3', 'Hungarian', `${OPENING} Be7 4. d4`),
      chapter('ITALIANA', 'chapter4', 'Rousseau', `${OPENING} f5 4. d3`),
      chapter('ITALIANA', 'chapter5', 'Only the opening', OPENING),
      chapter('ITALIANA', 'chapter6', 'For the other side', `${OPENING} Bc5 4. c3`, 'black'),
      chapter('ITALIANA', 'chapter7', 'Spanish', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'),
    ].join('\n'),
  },
  ITALIANB: { name: 'Small Italian', pgn: chapter('ITALIANB', 'chapterX', 'Short', `${OPENING} Bc5 4. O-O`) },
};

async function mockStudies(page: Page) {
  await mockNetwork(page);
  await mockEngine(page, { byFen: {} });
  const headers = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'last-modified', 'last-modified': 'Mon, 01 Jan 2026 00:00:00 GMT' };
  const list = Object.entries(STUDIES)
    .map(([id, s], i) => JSON.stringify({ id, name: s.name, createdAt: 1, updatedAt: 9 - i }))
    .join('\n');
  // added after mockNetwork, so these answer first
  await page.route('**/lichess.org/api/study/by/**', (r) => r.fulfill({ status: 200, body: `${list}\n`, headers }));
  await page.route(/lichess\.org\/api\/study\/ITALIAN[AB]\.pgn/, (r) => {
    const id = /study\/(\w{8})\.pgn/.exec(r.request().url())![1]!;
    return r.fulfill({ status: 200, body: r.request().method() === 'HEAD' ? '' : STUDIES[id]!.pgn, headers });
  });
}

/** The guide for an opening of the catalog, as White, on its last step. */
async function openStartStep(page: Page, search: string, title: string) {
  await page.goto('/');
  await page.getByTestId('search').fill(search);
  await page.getByTestId('search-results').getByText(title, { exact: true }).first().click();
  await page.getByTestId('color-white').click();
  await page.getByTestId('build-btn').click();
  for (let step = 2; step <= 4; step++) {
    await page.getByTestId('build-next').click();
    await expect(page.getByTestId('build-guide')).toHaveAttribute('data-step', String(step));
  }
}

test('the starting point: fitting chapters under their study, with their contents and a preview to click through', async ({ page }) => {
  await mockStudies(page);
  await openStartStep(page, 'italian game', 'Italian Game');

  const studies = page.getByTestId('start-study');
  await expect(studies).toHaveCount(2, { timeout: 20_000 });
  const main = studies.filter({ hasText: 'Italian for White' });
  // four of seven fit: not the bare opening, the chapter for Black or the Spanish; three are shown until asked
  await expect(main.getByTestId('start-row')).toHaveCount(3);
  await expect(main.getByTestId('start-show-all')).toHaveText('Show all 4 chapters');
  await main.getByTestId('start-show-all').click();
  await expect(main.getByTestId('start-row')).toHaveCount(4);
  for (const left of ['Only the opening', 'For the other side', 'Spanish']) await expect(page.getByTestId('build-guide')).not.toContainText(left);

  // the most lines first; side, first moves, lines, own moves and explanations
  const first = main.getByTestId('start-row').first();
  await expect(first).toContainText('Quiet game');
  await expect(first.getByTestId('start-side')).toHaveText('for White');
  await expect(first.getByTestId('start-moves')).toHaveText('3...Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 …');
  await expect(first.getByTestId('start-counts')).toHaveText('2 lines · 8 of your moves · with explanations');
  await expect(studies.filter({ hasText: 'Small Italian' }).getByTestId('start-counts')).toHaveText('1 line · 4 of your moves · moves only');

  // look into the chapter and click through it
  await first.getByTestId('start-show').click();
  const preview = page.getByTestId('start-preview');
  await expect(preview).toBeVisible();
  const board = page.getByTestId('start-board');
  const before = await board.getAttribute('data-fen');
  await preview.locator('[data-testid="nt-move"][data-san="Bc5"]').click();
  await expect(page.getByTestId('start-comment')).toHaveText('The calm reply.');
  await expect(board).not.toHaveAttribute('data-fen', before!);
  await preview.locator('[data-testid="nt-move"][data-san="c3"]').click();
  await expect(page.getByTestId('start-comment')).toHaveCount(0);
  await expect(preview.getByRole('link', { name: 'Open on Lichess' })).toHaveAttribute('href', 'https://lichess.org/study/ITALIANA/chapter1');
  // beside the list on a wide window
  const list = (await main.boundingBox())!;
  expect((await preview.boundingBox())!.x).toBeGreaterThan(list.x + list.width - 1);

  await page.getByTestId('start-use').click();
  await expect(first.getByTestId('start-chapter')).toBeChecked();

  // Back and Next stay at the top while the step is scrolled
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByTestId('build-prev')).toBeInViewport();

  // under the list on a narrow window
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await preview.boundingBox())!.y - ((await main.boundingBox())!.y + (await main.boundingBox())!.height)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('no fitting chapter: it says so and offers to choose the moves', async ({ page }) => {
  await mockStudies(page);
  await openStartStep(page, 'english opening', 'English Opening');
  await expect(page.getByTestId('start-no-fit')).toBeVisible();
  await expect(page.getByTestId('start-none')).toBeChecked();
  await expect(page.getByTestId('start-chapter')).toHaveCount(0);
});
