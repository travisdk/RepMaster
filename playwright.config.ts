import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  // on CI also an HTML report, which is kept with the traces when a test fails (see .github/workflows/ci.yml)
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: { baseURL: 'http://127.0.0.1:1420', viewport: { width: 1280, height: 860 }, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 }, launchOptions: { args: ['--mute-audio'] } } },
    // The desktop app runs in WebKitGTK on Linux; Playwright's WebKit is the closest match. Tests that touch files,
    // streams or other browser APIs run here too (see CLAUDE.md).
    // retries: Playwright's WebKit sometimes hangs while opening an empty tab, before any app or test code runs (see
    // docs/known-issues.md). A test that only passes on the second attempt is reported as "flaky", so it stays visible.
    { name: 'webkit', retries: 1, use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 860 } }, testMatch: /(importCollection|importChapters|fileImport|topbar|keepPages|learnActions|learnTree|branchTrain|focusTree|repertoireTree|sound|drillComments|treeMenu|contextMenu|lanSync|dialogs|engineArrows)\.spec\.ts/ },
  ],
  webServer: { command: 'pnpm dev', url: 'http://127.0.0.1:1420', reuseExistingServer: true, timeout: 60_000, env: { REPMASTER_QUIET: '1' } },
});
