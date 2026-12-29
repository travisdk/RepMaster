import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockEngine, mockNetwork } from './helpers';

// The arrows of the computer's three suggestions on the analysis board.

const FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const arrows = (page: Page) => page.getByTestId('analysis-board').locator('.engine-arrow');
const arrow = (page: Page, rank: number) => page.getByTestId('analysis-board').locator(`.engine-arrow[data-rank="${rank}"]`);
const widthOf = async (page: Page, rank: number) => Number(await arrow(page, rank).getAttribute('data-width'));

async function open(page: Page) {
  await mockNetwork(page);
  // two of the three start on e7, one behind the other
  await mockEngine(page, { byFen: { [FEN.split(' ').slice(0, 4).join(' ')]: { cp: 30, pv: ['e7e5'], more: [{ cp: 35, pv: ['e7e6'] }, { cp: 60, pv: ['g8f6'] }] } } });
  await page.goto('/');
  await page.getByTestId('nav-analysis').click();
  // the first line pushes the buttons down as it arrives: a click before that can miss
  await expect(page.getByTestId('engine-line')).toHaveCount(1);
  await page.getByTestId('new-position').click();
  await page.getByTestId('new-input').fill(FEN);
  await page.getByTestId('new-load').click();
  await expect(arrows(page)).toHaveCount(3);
}

test('one colour, the rank shown by width and strength, and the two from one square side by side', async ({ page }) => {
  await open(page);
  expect(await widthOf(page, 1)).toBeGreaterThan(await widthOf(page, 2));
  expect(await widthOf(page, 2)).toBeGreaterThan(await widthOf(page, 3));
  await expect(arrow(page, 1)).toHaveAttribute('fill-opacity', '1');
  await expect(arrow(page, 2)).toHaveAttribute('fill-opacity', '0.6');
  await expect(arrow(page, 3)).toHaveAttribute('fill-opacity', '0.35');
  const fills = await arrows(page).evaluateAll((els) => els.map((el) => getComputedStyle(el).fill));
  expect(new Set(fills).size).toBe(1);

  const startX = async (rank: number) => Number((await arrow(page, rank).getAttribute('data-mid'))!.split(',')[0]);
  expect(Math.abs((await startX(1)) - (await startX(2)))).toBeGreaterThan(0.2);

  // the arrow reaches outside the square it is anchored at: nothing cuts it off
  const board = (await page.getByTestId('analysis-board').boundingBox())!;
  const box = (await arrow(page, 1).boundingBox())!;
  expect(box.height).toBeGreaterThan(board.height / 8);
  expect(box.y).toBeGreaterThanOrEqual(board.y);
  expect(box.y + box.height).toBeLessThan(board.y + board.height / 2);
});

test('the line pointed at with the mouse or the keys brings its arrow out', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('line-mark')).toHaveCount(3);
  const before = await widthOf(page, 2);
  await page.getByTestId('engine-line').nth(1).hover();
  await expect(arrow(page, 2)).toHaveAttribute('fill-opacity', '1');
  await expect(arrow(page, 1)).toHaveAttribute('fill-opacity', '0.4');
  expect(await widthOf(page, 2)).toBeGreaterThan(before);
  await page.getByRole('heading', { level: 1 }).hover();
  await expect(arrow(page, 2)).toHaveAttribute('fill-opacity', '0.6');

  await page.getByTestId('engine-line').nth(1).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(arrow(page, 2)).toHaveAttribute('fill-opacity', '1');
});

test('a finger resting on a line shows its arrow and plays nothing', async ({ page }) => {
  await open(page);
  const line = page.getByTestId('engine-line').nth(2);
  await line.dispatchEvent('pointerdown', { pointerType: 'touch' });
  await expect(arrow(page, 3)).toHaveAttribute('fill-opacity', '1');
  await line.dispatchEvent('pointerup', { pointerType: 'touch' });
  await line.dispatchEvent('click');
  await expect(arrow(page, 3)).toHaveAttribute('fill-opacity', '0.35');
  await expect(page.getByTestId('an-move')).toHaveCount(0);
  await line.click(); // a click plays the line, as before
  await expect(page.getByTestId('an-move').first()).toBeVisible();
});

test('only the best, or none, and the choice is remembered', async ({ page }) => {
  await open(page);
  const panel = page.getByTestId('engine-panel');
  await panel.getByText('Advanced').click();
  await page.getByTestId('arrow-mode').selectOption('best');
  await expect(arrows(page)).toHaveCount(1);
  await expect(page.getByTestId('line-mark')).toHaveCount(1);
  await page.waitForTimeout(900); // the browser database is saved with a short debounce
  await page.reload();
  await page.getByTestId('nav-analysis').click();
  await expect(page.getByTestId('arrow-mode')).toHaveValue('best');
  await page.getByTestId('engine-panel').getByText('Advanced').click();
  await page.getByTestId('arrow-mode').selectOption('none');
  await expect(arrows(page)).toHaveCount(0);
  await expect(page.getByTestId('line-mark')).toHaveCount(0);
});

test('pictures on every board colour', async ({ page, browserName }) => {
  await open(page);
  for (const [theme, board] of [['dark', 'standard'], ['dark', 'green'], ['dark', 'brown'], ['dark', 'blue'], ['light', 'standard']] as const) {
    await page.getByTestId('nav-settings').click();
    await page.getByTestId(`look-${theme}`).click();
    await page.getByTestId(`board-${board}`).click();
    await page.getByTestId('back').click();
    await expect(page.locator('html')).toHaveAttribute('data-board', board);
    await expect(arrows(page)).toHaveCount(3);
    // one set of pictures: WebKit's would be written over Chromium's
    if (browserName === 'chromium') await page.screenshot({ path: `docs/screenshots/93-arrows-${board}-${theme}.png` });
  }
});

// A board that is drawn anew leaves a drawing of the old one waiting for the next frame: arrows that arrive in between
// must still reach the board on screen. Slow frames make that gap wide enough to hit every time.
test('the arrows come back after another page, also when frames are slow', async ({ page }) => {
  await page.addInitScript(() => {
    window.requestAnimationFrame = (run) => window.setTimeout(() => run(performance.now()), 150);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
  await open(page);
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('back').click();
  await expect(page.getByTestId('line-mark')).toHaveCount(3);
  await expect(arrows(page)).toHaveCount(3);
});
