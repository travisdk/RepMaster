# Known issues

## Playwright WebKit sometimes hangs while opening an empty tab

- **What happens:** a test in the `webkit` project runs out of its 60 seconds in `beforeEach`. In the trace, the browser context is created, but `Create page` never returns. No app code and no test code has run at that point.
- **How often:** once in 180 runs (`drillComments.spec.ts` and `learnActions.spec.ts` with `--repeat-each=10` in Chromium and WebKit, 2026-12-19).
- **Where the fault is:** in Playwright's WebKit, not in RepMaster.
- **What is done:** the `webkit` project in `playwright.config.ts` has `retries: 1`. A test that only passes on the second attempt is reported as "flaky", so it is not hidden.
