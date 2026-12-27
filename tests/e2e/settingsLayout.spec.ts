import { expect, test } from '@playwright/test';
import { mockNetwork } from './helpers';

for (const role of ['browser', 'desktop'] as const) {
  test(`${role}: the columns of Settings start on one line, and no section is empty`, async ({ page }) => {
    await mockNetwork(page);
    if (role === 'desktop') {
      // the desktop app's sync sections
      await page.addInitScript(() => {
        (window as unknown as { __REPMASTER_TEST__: Record<string, unknown> }).__REPMASTER_TEST__.lan = { role: 'desktop' };
      });
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('authors')).toBeVisible();

    const columns = page.locator('.settings-col');
    await expect(columns).toHaveCount(3);
    const tops = await Promise.all([0, 1, 2].map(async (i) => (await columns.nth(i).locator('section').first().boundingBox())!.y));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
    await expect(columns.nth(2).locator('section').first()).toHaveClass(/about/);

    const texts = await page.locator('.settings section').allInnerTexts();
    expect(texts.filter((text) => !text.trim())).toEqual([]);
    expect(await page.locator('.settings-col > :not(section)').count()).toBe(0);
  });
}
