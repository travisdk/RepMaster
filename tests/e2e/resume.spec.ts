import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockNetwork } from './helpers';

const game = (n: number) =>
  `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "TestUser"]\n[Black "Other ${n}"]\n[Date "2026.01.0${n}"]\n[Result "1-0"]\n[UTCDate "2026.01.0${n}"]\n[UTCTime "10:00:00"]\n[TimeControl "600"]\n[Link "https://www.chess.com/game/live/${n}"]\n\n1. d4 d5 2. Bf4 1-0\n`;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

/** The page is told it is hidden or in front, as when the screen of a phone goes off and on. */
const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

test('a fetch of games cut off by the screen going off goes on and finishes', async ({ page }) => {
  await mockNetwork(page);
  const asked: string[] = [];
  let release: (() => void) | undefined;
  await page.route('**/api.chess.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const path = route.request().url().split('/pub')[1]!;
    asked.push(path);
    const answer = (body: string) => route.fulfill({ status: 200, headers: CORS, body });
    if (path === '/player/testuser') return answer('{"username":"testuser"}');
    if (path.endsWith('/archives')) return answer('{"archives":["x/2026/01","x/2026/02","x/2026/03"]}');
    // the second month is under way when the screen goes off, and its connection is lost
    if (path.includes('2026/02') && asked.filter((p) => p.includes('2026/02')).length === 1) {
      await new Promise<void>((r) => (release = r));
      return route.abort();
    }
    return answer(game(Number(/2026\/0(\d)/.exec(path)![1])));
  });
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('chesscom-edit').click();
  await page.getByTestId('chesscom-user').fill('testuser');
  await page.getByTestId('chesscom-fetch').click();
  await expect(page.getByTestId('syncing-chesscom')).toContainText('month 2 of 3');

  await expect.poll(() => release !== undefined).toBe(true);
  await setHidden(page, true);
  release!();
  await expect(page.getByTestId('syncing-chesscom')).toContainText('Paused. It goes on when the app is open again');
  expect(asked.filter((p) => p.includes('2026/02'))).toHaveLength(1);

  await setHidden(page, false);
  await expect(page.getByTestId('chesscom-last')).toBeVisible();
  await expect(page.getByTestId('syncing-chesscom')).toHaveCount(0);
  expect(asked.filter((p) => p.includes('2026/01'))).toHaveLength(1);
  expect(asked.filter((p) => p.includes('2026/02'))).toHaveLength(2);
  expect(asked.filter((p) => p.includes('2026/03'))).toHaveLength(1);
  await page.getByTestId('nav-games').click();
  await page.getByTestId('games-tab-collection').click();
  await expect(page.getByTestId('library-imports')).toContainText('Chess.com: testuser · 3 games');
});
