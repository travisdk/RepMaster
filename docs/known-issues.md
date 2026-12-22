# Known issues

## Playwright WebKit sometimes hangs while opening an empty tab

- **What happens:** a test in the `webkit` project runs out of its 60 seconds in `beforeEach`. In the trace, the browser context is created, but `Create page` never returns. No app code and no test code has run at that point.
- **How often:** once in 180 runs (`drillComments.spec.ts` and `learnActions.spec.ts` with `--repeat-each=10` in Chromium and WebKit, 2026-12-19).
- **Where the fault is:** in Playwright's WebKit, not in RepMaster.
- **What is done:** the `webkit` project in `playwright.config.ts` has `retries: 1`. A test that only passes on the second attempt is reported as "flaky", so it is not hidden.

## `learnTree.spec.ts` (390 px) once waited a minute for `nav-add` in a full run

- **What happens:** in one full `pnpm test:full` run (2026-12-21, Chromium), the test "390 x 844: the tree opens under the board…" ran out of its 60 seconds on `await page.getByTestId('nav-add').click()`, the first thing it does after `page.goto('/')`. The top bar's "Import" item was not found for the whole minute.
- **How often:** once. The same test passed alone, after the test before it in the same file, after the 74 tests before it in one worker, and 10 times in a row (`--repeat-each=10`, Chromium, 20 runs together with the other test of the file).
- **What is known:** the test had not reached any tree code, it failed on its first action. So the failure is not tied to the tree: `nav-add` is an item of the top bar, which moves items into "More" by measured width (`TopNav.tsx`). Whether the top bar measured a wrong width once, or the page did not load, is not known.
- **What is done:** `playwright.config.ts` now has `trace: 'retain-on-failure'` (the screenshot on failure was already there). The next red run leaves a trace in `test-results/` that shows the page and the network at that moment. If it is the top bar, the trace will show the items in "More".
