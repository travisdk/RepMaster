import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { pair, syncWith } from '../../src/core/sync/protocol';
import type { Transport } from '../../src/core/sync/protocol';
import { hostFor, memoryKeys } from '../unit/lanHelpers';
import { nodePake } from '../unit/pakeHelper';
import { createOpening, world } from '../unit/syncHelpers';
import { mockNetwork, expectDialog } from './helpers';

/** The app as a desktop or a phone, with sync; the network is replaced by functions of the test. */
async function open(page: Page, role: 'desktop' | 'phone', send?: (message: string) => Promise<string>) {
  await mockNetwork(page);
  await page.addInitScript((lan) => {
    (window as unknown as { __REPMASTER_TEST__: Record<string, unknown> }).__REPMASTER_TEST__.lan = lan;
  }, { role });
  await page.exposeFunction('__pakeStart', nodePake.start);
  await page.exposeFunction('__pakeFinish', nodePake.finish);
  if (send) await page.exposeFunction('__lanSend', (_address: string, _port: number, message: string) => send(message));
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
}

test('the browser version has no sync', async ({ page }) => {
  await mockNetwork(page);
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('lichess-section')).toBeVisible();
  await expect(page.getByTestId('sync-answer')).toHaveCount(0);
  await expect(page.getByTestId('sync-ask')).toHaveCount(0);
});

test('phone: pair, sync with a receipt, and friendly messages', async ({ page }) => {
  const computer = await world().device();
  await createOpening(computer, 'From the computer', 'white', ['e2e4 e7e5 g1f3']);
  const { host } = hostFor(computer);
  let reachable = true;
  await open(page, 'phone', async (message) => {
    if (!reachable) throw new Error('connect ECONNREFUSED');
    return host.handle(message);
  });
  await expect(page.getByTestId('sync-answer')).toHaveCount(0); // a phone does not answer others
  const problem = page.getByTestId('sync-problem');
  const { code } = host.addDevice();
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');

  await page.getByTestId('sync-ask-open').click();
  await expectDialog(page, 'sync-pair-dialog');
  await page.getByTestId('sync-host').fill('my computer');
  await page.getByTestId('sync-code-input').fill(code);
  await page.getByTestId('sync-pair').click();
  await expect(problem).toContainText('does not look like an address');

  await page.getByTestId('sync-host').fill('192.168.1.20');
  await page.getByTestId('sync-code-input').fill(wrong);
  await page.getByTestId('sync-pair').click();
  await expect(problem).toContainText('The code does not match');

  await page.getByTestId('sync-code-input').fill(code);
  await page.getByTestId('sync-pair').click();
  await expect(page.getByTestId('sync-computer')).toContainText('Desk');
  await expect(problem).toHaveCount(0);

  await page.getByTestId('sync-now').click();
  await expect(page.getByTestId('sync-receipt')).toContainText(/Synced with Desk: \d+ changes received, 0 sent\./);

  reachable = false;
  await page.getByTestId('sync-now').click();
  await expect(problem).toContainText('The computer does not answer');
  await expect(problem).not.toContainText('ECONNREFUSED');

  // the button on Home, and what came from the computer
  reachable = true;
  await page.getByRole('button', { name: 'RepMaster' }).click();
  await page.getByTestId('home-sync').click();
  await expect(page.getByTestId('sync-receipt')).toContainText('0 changes received, 0 sent.');
  await page.getByTestId('open-repertoire').click();
  await expect(page.getByText('From the computer').first()).toBeVisible();
});

test('desktop: off until turned on, a code, a paired device that syncs and is removed', async ({ page }) => {
  await open(page, 'desktop');
  const section = page.getByTestId('sync-answer');
  await expect(page.getByTestId('sync-on')).not.toBeChecked();
  await expect(page.getByTestId('sync-add')).toHaveCount(0);
  expect(await page.evaluate(() => '__lanAnswer' in window)).toBe(false);

  await page.getByTestId('sync-on').check();
  await expect(page.getByTestId('sync-address')).toHaveText('Address: 192.168.1.20 · port 47615');
  await page.getByTestId('sync-add').click();
  await expectDialog(page, 'sync-code-box');
  const code = (await page.getByTestId('sync-code').innerText()).replace(/\D/g, '');
  expect(code).toMatch(/^\d{6}$/);

  const phone = await world().device();
  await createOpening(phone, 'From the phone', 'black', ['e2e4 c7c6']);
  const keys = memoryKeys();
  const transport: Transport = (message) => page.evaluate((m) => (window as unknown as { __lanAnswer: (m: string) => Promise<string> }).__lanAnswer(m), message);
  const { link } = await pair(transport, code, 'My phone', keys, nodePake);
  await expect(page.getByTestId('sync-code-box')).toHaveCount(0);
  await expect(section.getByTestId('sync-devices')).toContainText('My phone');
  await expect(section.getByTestId('sync-devices')).toContainText('Not synced yet');

  const receipt = await syncWith(transport, link, phone.repos.sync, keys);
  expect(receipt.sent).toBeGreaterThan(0);
  await expect(section.getByTestId('sync-devices')).toContainText('Last synced');

  await page.getByTestId('sync-remove').click();
  await expectDialog(page, 'sync-remove-ask');
  await page.getByTestId('sync-remove-yes').click();
  await expect(page.getByTestId('sync-devices')).toHaveCount(0);
  await expect(syncWith(transport, link, phone.repos.sync, keys)).rejects.toMatchObject({ problem: 'unknown' });

  await page.getByTestId('sync-on').uncheck();
  await expect(page.getByTestId('sync-add')).toHaveCount(0);
  expect(await page.evaluate(() => '__lanAnswer' in window)).toBe(false);
});
