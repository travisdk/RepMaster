# CLAUDE.md

## Test strategy

**Fixed rules. Locally the aim is fast and targeted; the full run happens in CI after a push.**

- While working: only `pnpm test:changed`, plus the single Playwright specs that cover the screens changed (by file name or with `-g`).
- After fixing a failing test: run that test again, not the whole set.
- `pnpm test:commit` at most once per task, at the end.
- `pnpm test:full` only when the user asks for it, or when Rust code, Cargo files, the Tauri config, the database schema or `playwright.config.ts` have changed.
- Never repeat a run that has just been green when nothing has changed since.

### The real app: never the user's data

**When the real app is started for a test (`scripts/real-app`, an emulator or anything else), ALL of the app's data folders must point to a temporary folder: `HOME`, `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `XDG_CACHE_HOME`. The user's own repertoire, settings and keys are never opened or changed.**

- `XDG_DATA_HOME` alone is not enough: the app's saved data lies under `XDG_CONFIG_HOME`.
- The keychain is reached over the session bus, not through a folder: shut it off too (`DBUS_SESSION_BUS_ADDRESS=disabled:`).
- The scripts in `scripts/real-app/` do all of this themselves (`isolate.sh`, `isolate.py`). Use them, or source them.
- An Android emulator has its own storage. Never copy the user's data or sign-ins into it.

### Where the tests live

All tests are under `tests/`:

- `tests/unit/`: the unit tests, run by Vitest. Files are `*.test.ts`. A test that takes more than about a second (real Stockfish, big data files, calibration) goes in a `*.slow.test.ts` file: `vitest run` leaves those out, `pnpm test:slow` and CI run them. The test files share their worker (`isolate: false` in `vite.config.ts`), so a test that changes something global puts it back. Their helpers and mocks (`helpers.ts`, `mocks.ts`, `mockEngine.ts`, `mockExplorer.ts`, `nodeDriver.ts`, `engineHelpers.ts` and so on) are here too.
- `tests/e2e/`: the end-to-end tests, run by Playwright in Chromium and WebKit. Files are `*.spec.ts`. Their helpers (`helpers.ts` with `mockNetwork`) are here. The e2e tests may import from `tests/unit/` (for example `mockExplorer.ts`), never the other way round.
- `tests/fixtures/`: data used by both kinds (PGN text, master-games JSON). Data used by only one kind lives with that kind.

`.test.ts` is Vitest and `.spec.ts` is Playwright. Put a new test in the folder of its kind, and name it by the same rule. Vitest only reads `tests/unit/`, Playwright only reads `tests/e2e/` (`testDir` in `playwright.config.ts`).

| Change | Run |
| --- | --- |
| Visual only (CSS, colours, piece sets, icons, images, spacing, texts that do not change behaviour) | `pnpm test:visual <screen>...` (typecheck + screenshots of the named screens only). No unit or other Playwright tests. |
| Behaviour, while working | `pnpm test:changed` (typecheck + `vitest related` on the changed files) and the Playwright specs of the changed screens |
| End of a task with behaviour changes, once | `pnpm test:commit` (typecheck, lint, all ordinary unit tests; not the slow ones) |
| Asked for, or Rust, Cargo files, Tauri config, database schema or `playwright.config.ts` changed | `pnpm test:full` (typecheck, lint, all unit tests including the slow ones, all e2e tests). No build. |
| A Linux build of the app is needed | `pnpm test:build` (`tauri build`) |

`pnpm test:slow` runs only the slow unit tests.

Rules:

- Automatic tests and scripts never play sound. The app is silent under the Playwright tests (the test marker, and the browser's automation flag), and under `REPMASTER_QUIET=1 pnpm dev`, which the Playwright web server and `scripts/real-app/` use. Do not remove that, and do not start the app for a script without it. The user's own sound setting is never changed by tests.
- Screenshots in `docs/screenshots` only when the UI changed, and only of the affected screens.
- Never skip, disable or weaken a failing test. If a test is slow, mention it in the report instead.
- A test that is slow or flaky is fixed at its cause (fixed waits, slow setup, the real engine where a mock is enough), not removed.
- The desktop app runs in WebKitGTK on Linux, not in Chromium. Tests that touch files, streams or other browser APIs (file pickers, `Blob`, `ReadableStream`, `DecompressionStream`, `TextDecoder`, clipboard, drag and drop) must also run in Playwright's WebKit project: `pnpm exec playwright test --project=webkit <file>`. Add the spec (in `tests/e2e/`) to the `testMatch` of the `webkit` project in `playwright.config.ts`. Green Chromium tests alone do not show that such a feature works in the app. To check the real engine or the real window, use `scripts/real-app/`: it drives the real Tauri app and WebKitGTK under X11, with the native file dialog. Use it when something depends on WebKitGTK or on native dialogs. It is not part of the ordinary test runs, `pnpm test:*` or CI, and needs `xdotool` and ImageMagick (see its README).

### While working with tests

- **Stop rule:** if the same test fails twice in a row after a change, stop. Report what was tried and what is seen, and wait. Do not try a third variant on your own.
- Run single specs while working; run the whole suite only at the end.
- Use `--reporter=line`.
- Read screenshots and whole log files only when a test fails and they are needed.
- Never read `src/data/wikibooks/positions.json` in its entirety.

## UI-regler

En formular eller bekræftelse, der åbnes af et klik, åbner i den fælles dialog (`src/ui/Dialog.tsx`) eller som popover ved knappen (`src/ui/AskPopover.tsx`), aldrig som en sektion længere nede på siden. Undtagelse: sider, hvor formularen er hovedindholdet.

## Licens og andres kode

RepMaster er AGPL-3.0-only. Derfor:

- Læs, klon eller port aldrig kildekode fra andre projekter for at genskabe deres funktionalitet. Brug kun offentligt dokumenterede formater og API'er og biblioteker, der står i package.json.
- Tilføj aldrig understøttelse af nye filformater, nye eksterne tjenester eller nye afhængigheder, som opgaven ikke udtrykkeligt beder om. Spørg først, og beskriv licensen.
- Nye afhængigheder skal have en licens, der er forenelig med AGPL-3.0. GPL-2.0 uden "eller senere" er ikke forenelig.
