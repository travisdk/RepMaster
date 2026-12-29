import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { continueAfterImport, chooseSide, mockNetwork, expectDialog } from './helpers';

const game = (n: number, black: string, control = '180+2') =>
  `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "TestUser"]\n[Black "${black}"]\n[Date "2026.01.0${n}"]\n[Result "1-0"]\n[UTCDate "2026.01.0${n}"]\n[UTCTime "10:00:00"]\n[TimeControl "${control}"]\n[Link "https://www.chess.com/game/live/${n}"]\n\n1. d4 {[%clk 0:03:00]} 1... d5 {[%clk 0:02:59]} 2. Bf4 {[%clk 0:02:58]} 1-0\n`;
const MONTH = [game(1, 'Ada'), game(2, 'Bo'), game(3, 'Speedy', '60')].join('\n');
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

/** Chess.com is always mocked: nothing here reaches the real one. */
async function mockChessCom(page: Page, asked: string[]) {
  await page.route('**/api.chess.com/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const path = request.url().split('/pub')[1]!;
    asked.push(path);
    const answer = (body: string) => route.fulfill({ status: 200, headers: CORS, body });
    if (path === '/player/testuser') return answer('{"url":"https://www.chess.com/member/TestUser","username":"testuser"}');
    if (path === '/player/testuser/games/archives') return answer('{"archives":["https://api.chess.com/pub/player/testuser/games/2026/01"]}');
    if (path === '/player/testuser/games/2026/01/pgn') return answer(MONTH);
    return route.fulfill({ status: 404, headers: CORS });
  });
}

test('the games are fetched by username, listed under Games, shown at a position and removed again', async ({ page }) => {
  const asked: string[] = [];
  await mockNetwork(page);
  await mockChessCom(page, asked);
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  const section = page.getByTestId('chesscom-section');

  await page.getByTestId('chesscom-edit').click();
  await expectDialog(page, 'chesscom-dialog');
  await page.getByTestId('chesscom-user').fill('nobody');
  await page.getByTestId('chesscom-fetch').click();
  await expect(page.getByTestId('chesscom-problem')).toContainText('no user with that name');

  await page.getByTestId('chesscom-edit').click();
  await expectDialog(page, 'chesscom-dialog');
  await page.getByTestId('chesscom-user').fill('testuser');
  await page.getByTestId('chesscom-fetch').click();
  await expect(page.getByTestId('chesscom-last')).toBeVisible();
  await expect(page.getByTestId('chesscom-sync')).toBeVisible();
  await expect(section).not.toContainText(/database|engine|download/i);
  await section.screenshot({ path: 'docs/screenshots/80-settings-chesscom-1180.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await section.screenshot({ path: 'docs/screenshots/81-settings-chesscom-390.png' });
  await page.setViewportSize({ width: 1180, height: 800 });

  await page.getByTestId('nav-games').click();
  await page.getByTestId('games-tab-collection').click();
  await expect(page.getByTestId('library-imports')).toContainText('Chess.com: TestUser · 2 games');
  await expect(page.getByTestId('library-game').first()).toContainText('Chess.com');

  // a repertoire with the same moves: "Your games from this position", and the opening check of a fetched game
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. d4 d5 2. Bf4');
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await page.getByTestId('nav-repertoire').click();
  await page.getByTestId('rep-white').locator('[data-testid^="opening-row"], a, button').filter({ hasText: /Queen|London/ }).first().click();
  await page.getByTestId('tree-more').click();
  await page.getByTestId('own-games-open').click();
  await expect(page.getByTestId('own-games-count')).toContainText('2');
  await expect(page.getByTestId('own-game').first()).toContainText('Chess.com');
  await page.getByTestId('own-game').first().click();
  await expect(page.getByTestId('view-source')).toHaveText('Chess.com');
  await expect(page.getByTestId('opening-check')).toBeVisible();

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('chesscom-remove').click();
  await expectDialog(page, 'chesscom-remove-ask');
  await page.getByTestId('chesscom-remove-yes').click();
  await expect(page.getByTestId('chesscom-remove')).toHaveCount(0);
  await page.getByTestId('nav-games').click();
  await expect(page.getByTestId('library-empty')).toBeVisible();
  expect(asked.every((p) => p.startsWith('/player/'))).toBe(true);
});
