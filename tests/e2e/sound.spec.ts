import { expect, test } from '@playwright/test';
import { chooseSide, continueAfterImport, mockNetwork, playLearnLine } from './helpers';

test.beforeEach(async ({ page }) => {
  await mockNetwork(page);
  // counts the audio contexts the app creates, from before the app loads
  await page.addInitScript(() => {
    const w = window as unknown as { __audioContexts: number };
    w.__audioContexts = 0;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor(...args: ConstructorParameters<typeof AudioContext>) {
        super(...args);
        w.__audioContexts++;
      }
    } as typeof AudioContext;
  });
});

test('a short walk through a line in Learn makes no sound: no AudioContext is created', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('nav-add').click();
  await page.getByTestId('add-input').fill('1. d4 e5');
  await expect(page.getByTestId('add-preview')).toBeVisible();
  await chooseSide(page, 'white');
  await page.getByTestId('add-confirm').click();
  await continueAfterImport(page);
  await expect(page.getByTestId('learn-board')).toBeVisible();

  // the moves that would make sounds: every move of the line, and the finished line
  await playLearnLine(page, 'white');
  await expect(page.getByTestId('line-done')).toBeVisible();

  expect(await page.evaluate(() => (window as unknown as { __audioContexts: number }).__audioContexts)).toBe(0);
});

test('control: the counter does count an audio context that is created (so the zero above means something)', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => new AudioContext());
  expect(await page.evaluate(() => (window as unknown as { __audioContexts: number }).__audioContexts)).toBe(1);
});
