import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockNetwork } from './helpers';
import type { Mocks } from './helpers';

async function openFamily(page: Page, mocks: Mocks, title: string) {
  await mockNetwork(page, mocks);
  await page.goto('/');
  await page.getByTestId('featured').getByText(title, { exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
}

test('the opening page fills up while studies are found, and says it is searching', async ({ page }) => {
  await openFamily(page, { explorer: 'auth', requests: [], studies: 'two-slow' }, 'Caro-Kann Defense');
  await page.getByTestId('variants').getByText('Advance Variation', { exact: true }).click();
  const chapters = page.getByTestId('chapters');
  // the first study arrives and shows up while the second is still being fetched
  await expect(chapters).toContainText('Mini Caro-Kann', { timeout: 15_000 });
  await expect(chapters).not.toContainText('Slow Caro-Kann');
  await expect(page.getByTestId('group-indexing')).toBeVisible();
  // then the slow one joins, without any navigation, and the searching line goes away
  await expect(chapters).toContainText('Slow Caro-Kann', { timeout: 20_000 });
  await expect(page.getByTestId('group-indexing')).toHaveCount(0, { timeout: 20_000 });
});

test('nothing found: friendly, honest text with the two actions, and no "still looking"', async ({ page }) => {
  await openFamily(page, { explorer: 'auth', requests: [] }, 'Sicilian Defense');
  await expect(page.getByTestId('no-studies')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('no-studies')).toContainText("didn't find a study for this opening");
  await expect(page.getByTestId('group-indexing')).toHaveCount(0);
  await expect(page.getByTestId('find-more')).toBeVisible();
  await expect(page.getByTestId('find-more')).toHaveText('Find more on Lichess');
  await page.getByTestId('paste-link').click();
  await expect(page.getByTestId('add-input')).toBeVisible();
});

test('studies that fail to load do not keep "still looking" on forever', async ({ page }) => {
  await openFamily(page, { explorer: 'auth', requests: [], exports: 'fail' }, 'Caro-Kann Defense');
  await page.getByTestId('variants').getByText('Advance Variation', { exact: true }).click();
  await expect(page.getByTestId('no-studies')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('group-indexing')).toHaveCount(0);
});

test('a rate limit is waited out and indexing carries on in the same session', async ({ page }) => {
  const mocks: Mocks = { explorer: 'auth', requests: [], exports: { rateLimited: 3 } };
  await openFamily(page, mocks, 'Caro-Kann Defense');
  await page.getByTestId('variants').getByText('Advance Variation', { exact: true }).click();
  await expect(page.getByTestId('chapters')).toContainText('Mini Caro-Kann', { timeout: 20_000 });
  expect(mocks.requests.filter((u) => u.startsWith('GET') && u.includes('AAAAAAAA.pgn')).length).toBeGreaterThanOrEqual(4); // 3 x 429, then the real one
});

/**
 * Four moves with very different numbers of games. Nf3 is rare (4 %) and has few draws (5 %): its draw segment has no
 * room for a number.
 */
const PLAYED = JSON.stringify({
  white: 14_000,
  draws: 2000,
  black: 9000,
  moves: [
    { san: 'e5', uci: 'e4e5', white: 8850, draws: 1475, black: 4425 },
    { san: 'd4', uci: 'd2d4', white: 3600, draws: 600, black: 1800 },
    { san: 'Nc3', uci: 'b1c3', white: 1375, draws: 250, black: 875 },
    { san: 'Nf3', uci: 'g1f3', white: 510, draws: 50, black: 440 },
  ],
});

/** The list on a catalog opening's page, with these moves, in this theme. */
async function openPlayed(page: Page, theme: 'light' | 'dark') {
  await mockNetwork(page, { explorer: 'ok', requests: [] });
  await page.route('**/explorer.lichess.ovh/**', (r) => r.fulfill({ status: 200, body: PLAYED, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' } }));
  await page.goto('/');
  if (theme === 'dark') {
    await page.getByTestId('nav-settings').click();
    await page.getByTestId('look-dark').click();
    await page.getByTestId('nav-home').click();
  }
  await page.getByTestId('featured').getByText('Caro-Kann Defense', { exact: true }).click();
  await expect(page.getByTestId('outcome-bar')).toHaveCount(4);
}

test('what is played here: every bar has the full width, a narrow segment has no number, the tooltip has all three', async ({ page }) => {
  await openPlayed(page, 'light');
  const bars = page.getByTestId('outcome-bar');
  const widths = await bars.evaluateAll((all) => all.map((b) => b.getBoundingClientRect().width));
  expect(widths[0]).toBeGreaterThan(150);
  for (const width of widths) expect(width).toBeCloseTo(widths[0]!, 0);

  // Nf3: 4 % of the games, 51 / 5 / 44
  const rare = page.getByTestId('explorer').locator('tr').filter({ has: page.locator('th', { hasText: 'Nf3' }) });
  await expect(rare.locator('.share')).toHaveText('4%1k');
  await expect(rare.locator('.seg.w')).toHaveText('51%');
  await expect(rare.locator('.seg.d')).toHaveText('');
  await expect(rare.locator('.seg.b')).toHaveText('44%');
  const share = async (side: string) => (await rare.locator(`.seg.${side}`).boundingBox())!.width / widths[3]!;
  expect(await share('w')).toBeCloseTo(0.51, 1);
  expect(await share('d')).toBeCloseTo(0.05, 1);
  const sentence = 'Nf3: played in 4 % of games. White wins 51 %, draws 5 %, Black wins 44 %.';
  await expect(rare).toHaveAttribute('title', `${sentence} Games: 1,000.`);
  await expect(rare.locator('.sr-only')).toHaveText(sentence);
  // no number is cut off or runs into its neighbour
  expect(await page.locator('.outcome-bar .seg').evaluateAll((all) => all.filter((s) => s.scrollWidth > s.clientWidth && s.textContent).length)).toBe(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`what is played here in the ${theme} theme: three clearly different segments`, async ({ page }) => {
    await openPlayed(page, theme);
    const colors = await page
      .getByTestId('outcome-bar')
      .first()
      .evaluate((el) => {
        const bg = (c: string) => getComputedStyle(el.querySelector(`.seg.${c}`)!).backgroundColor;
        return { w: bg('w'), d: bg('d'), b: bg('b'), outline: getComputedStyle(el).outlineStyle };
      });
    expect(new Set([colors.w, colors.d, colors.b]).size).toBe(3);
    expect(colors.outline).toBe('solid'); // an edge, so no end disappears into the page
    for (const size of [{ width: 1920, height: 1080 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(size);
      await page.getByTestId('explorer').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `docs/screenshots/91-played-here-${theme}-${size.width}.png` });
    }
  });
}
