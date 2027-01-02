<p align="center">
  <img src="assets/logo/repmaster.svg" width="96" height="96" alt="RepMaster logo">
</p>

# RepMaster

Chess repertoire trainer

[![CI](https://github.com/travisdk/RepMaster/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/travisdk/RepMaster/actions/workflows/ci.yml)

**Version 1.0 beta 10 · work in progress.** More features will be added along the way.

A free, open source chess opening trainer (Tauri 2 + React + TypeScript, AGPL-3.0).

## Development

```
pnpm install
pnpm dev          # web UI in the browser
pnpm tauri dev    # desktop app
pnpm test         # unit tests (vitest, tests/unit)
pnpm test:slow    # the slow unit tests (*.slow.test.ts)
pnpm e2e          # Playwright flows (tests/e2e), all network mocked
cargo test --lib  # in src-tauri: Rust unit tests
# (the unit and e2e tests of sync build src-tauri/pake themselves, so they need cargo too)
pnpm tauri build  # release build
```

## Signing in with Lichess

Lichess' opening explorer needs a logged-in user, so RepMaster has a **Sign in with Lichess** button
(Settings, and right where the move statistics would be). Signing in is free and gives you:

- move statistics from the opening explorer,
- access to unlisted studies you open by link,
- faster loading of studies (higher rate limits).

RepMaster asks for **no permissions** (no OAuth scopes): it cannot see private data or act on your
behalf. Everything else in the app works without signing in.

How it works: OAuth2 Authorization Code with PKCE (S256) as a public client (`client_id=repmaster`,
no secret). RepMaster opens Lichess in your browser, receives the redirect on a temporary server on
`127.0.0.1` (random free port, closed right after, gives up after 3 minutes), exchanges the code for
a token and asks Lichess for your username. **Sign out** revokes the token at Lichess and deletes it
locally. If Lichess ever answers 401, you are simply signed out and the friendly prompt returns.

**Where the token lives:** in the operating system's keychain (Secret Service on Linux, Credential
Manager on Windows, Keychain on macOS), never in plain text in the database. If no keychain is
available it is kept in RepMaster's own local data instead, and Settings says so. A token from older
versions in the database is moved into the keychain at startup. Under *Advanced* in Settings you can
paste a personal token instead; it is stored the same way (and is not revoked on sign out, since it
is yours).

### Your own games

The first time you are signed in, RepMaster asks whether it should fetch your own games. If you say yes, your blitz,
rapid, classical and correspondence games (no bullet, no variants) are saved as the collection "Lichess: <name>", and
new ones are fetched each time RepMaster starts. They show up under Games and in "Your games from this position" on the
Analysis screen. Settings has the on/off switch, "Sync now", and a button that removes the fetched games again.

Games from Chess.com can be fetched too: write your username under Settings, *Chess.com* (no sign-in). Blitz, rapid and
daily games (no bullet, no variants) are saved as the collection "Chess.com: <name>". The first time every month is
fetched; later only new months and the current one. A fetched game from either site can be checked against your
repertoire (the *opening check*) when you open it. RepMaster uses Chess.com's public
[Published-Data API](https://www.chess.com/news/view/published-data-api): read only, one request at a time, with only the
username in the address. RepMaster is not affiliated with Chess.com and uses none of its board colours, pieces, sounds or
symbols.

## Repertoire, colours, explanations and tactics

- **My repertoire** lists every opening you are learning, always in two sections: White and Black.
  Each opening page has an *I want to play: White | Black* choice (remembered per opening family);
  *Learn* always uses it. An opening you already have can be switched to the other colour from its
  own page (its progress starts over). The same study can exist once as White and once as Black.
- **About this position** (Wikibooks) is a small collapsible box under the study's own comment in
  Learn mode and on the family/variant pages.
- **Tactics** are puzzles from games that went through your opening, for your colour and level
  (start about 1200, adjusted after each puzzle). A puzzle solved without a mistake is not shown
  again; a failed one becomes a repetition card (FSRS) and comes back in *Train now*, at most
  *Tactics per day* (Settings, default 5) so opening training stays the main thing.

## Learning by playing, and which side you play

- **Learn is played by hand.** The app plays the opponent's moves (with a short pause); at the user's
  moves it stops, shows the comment and an arrow, and waits for the user to move the piece (drag, or click
  piece and square). A wrong move goes back with a friendly note and counts for nothing (Learn is a
  walk-through, not a test; the repetition schedule is not touched). A line is gone through in rounds: the
  first with the arrow, the last from memory (Settings: 1 or 2 rounds, default 2). A miss from memory brings
  the arrow up and the round is played once more; *Show move* plays the move for the user, with the same
  effect. Only a round played through from memory without help makes the moves ready for Drill. *Back* takes
  the user's last move back; *Skip this line* moves on. The state machine is `src/core/learnFlow.ts`.
- **The side is always asked.** An import asks "Which side do you want to play?" with a small board for each
  side; the app's suggestion (the side a study is written for, or the side that usually plays the recognised
  opening) is labelled *Suggestion* with the reason, and nothing is preselected: the import cannot be saved
  before every chapter has a side. "You play White/Black" is shown next to the board in Learn, Drill,
  Tactics and on the opening page (click it to switch side), and the first time an opening is learned from
  the side that meets it, a note says so. *F* (or the button) flips the board for a moment; nothing is saved.

## Synchronisation between your own devices

Your phone (or a second computer) can sync with your desktop while both are on the same Wi-Fi: no account, no cloud.

1. On the computer: *Settings → Sync with your other devices*, turn it on and choose *Add a device*. It shows an address
   and a 6-digit code.
2. On the other device: *Settings → Sync with the computer*, enter the address and the code and choose *Pair*.
3. From then on: *Sync now*, there or on Home. The computer must be on, with RepMaster open.

If the computer has a firewall, it must let TCP port **47615** in from the local network (with ufw:
`sudo ufw allow from 192.168.0.0/16 to any port 47615 proto tcp`). The web demo and the browser version have no sync.
How pairing and encryption work is in [docs/sync.md](docs/sync.md).

It carries what you have made or learned (openings and their trees, review progress and history, tactics, saved
analyses, games against the computer, starred master games and the training settings). Sign-ins, fetched games, PGN
collections and settings of the device, such as theme and sound, stay where they are. These are the rules:

- **The newest change wins.** If you changed the same thing on two devices, the later change is kept. Moves added on
  either device are all kept, and if you chose different moves in one position, the newest choice wins and the other move is
  set aside, not deleted. A card takes the state of its latest review.
- **A deletion is carried over.** A branch you delete on one device is deleted on the other too, also if you have trained
  it there in the meantime. (A move you *add* to the branch after it was deleted brings the path to it back.)
- **A restored backup makes a new identity.** After restoring a backup, the device counts as a new one, and the first
  synchronisation compares everything.
- **A backup holds no key and no sign-in.** After restoring one, pair the devices again and sign in to Lichess again.

## Analysis and playing against the computer

- **Analysis** (menu *Analysis*, and the button *Analyse this position* in Learn, Drill after an answer, Tactics
  after a solution, and on opening pages). A free board for both sides (drag or click, click), a move list with
  variations (delete a move, make a variation the main line, arrow keys, `F` flips), the three best lines in
  plain words ("White is slightly better") with arrows and a bar, a switch to turn the computer off, numbers
  only under *Advanced*. The search is background work: it stops when the position changes, when the page is
  left and when the app is in the background. New position: the start, a pasted FEN or a pasted PGN with
  variations; copy FEN and PGN; *Add to my repertoire* (as a new opening, which asks which side you play, or a
  line into an opening you have); save under a name and reopen from *My analyses*. Below the board: "You are in",
  the Wikibooks box and what is played here (needs the Lichess sign-in). `src/core/analysisTree.ts`.
- **Play** (menu *Play*, and *Play on from here*). One setup screen: side (or random), level 400–3000 with a
  short description, where to start (the usual, this position, or one of the user's openings: the computer then
  follows a random line of it for as long as the user does), clock (none, 5+3, 10+5, 15+10) and *Human-like
  opening* (on by default; with the Lichess sign-in the computer picks the opening moves by how often players of
  that level play them, then plays on by itself; without it, no message, it simply plays). During the game: take
  back, hint (an arrow, noted in the game), offer a draw (accepted only late and when the position is level:
  `src/core/opponent.ts`), resign. No evaluation is shown. After the game: the result, *Analyse the game*
  (a review that marks the user's inaccuracies `?!`, mistakes `?` and blunders `??` from the loss in evaluation,
  thresholds in `src/core/gameReview.ts`, with the better move as an arrow), the **opening check** (where the game
  left the user's repertoire and who left it; a user slip can be put in Drill as an extra repetition card, an
  opponent's surprise leads to *Build on from here*), copy PGN, *Play again*, and the list *My games*.
- **How the strength is lowered** (`src/core/strength.ts`, one table with the parameters of each level): from
  1400 Elo up Stockfish's own limiter (`UCI_LimitStrength` + `UCI_Elo`, checked to exist in the bundled lite
  build, together with a depth that grows with the level); 3000 is full strength. Below that (400–1200) a shallow
  search (depth 1–6) with a cap on positions searched, `Skill Level` 0–10, and a controlled random pick among
  the best 4–6 lines: only moves at most 150–400 centipawns worse than the best are possible, and better ones are
  more likely, so a low level makes human-looking slips and never gives away the queen for nothing; a mate in one
  is always played. The computer pauses 0.3–2.2 seconds, longer at low levels. One engine serves everything, with
  a queue: work that is not background work goes first and stops a running background search.
- **Calibration**: `pnpm calibrate` lets the levels play each other (real Stockfish, several processes) and
  writes `docs/calibration.md`.

## Checking moves, building a repertoire and finding gaps

- **Stockfish** is built into the app (see *Chess engine* below); the user never installs or starts anything.
- **Why is my move bad?** In Drill, after a wrong move, a button plays the opponent's best answer and a
  few more moves on the board and says in plain words what goes wrong (a mate threat, material,
  castling, an attack). No numbers are shown. If the move is about as good as the repertoire's, the app
  says so and offers *Accept my move*, which puts it into the repertoire in place of the old one (the
  moves that followed the old one are removed; *Find gaps* can fill them in again).
- **Build my repertoire** (a guide: opening and colour, level, how thorough, optional study as the
  starting point; needs a Lichess sign-in) builds a move tree from what is really played:
  the user's moves come from the starting study, else from master games (or Lichess games of players
  rated 2000+ when the masters have fewer than 30 games in the position), checked by Stockfish (a
  candidate that loses more than about half a pawn is skipped); the opponent's moves come from Lichess
  games at the chosen level, most common first until 70 / 85 / 95 % of the games in the position are
  covered. A branch stops when its chance falls under 1 % or after 12 of the user's moves. Comments come
  from the study, else from Wikibooks. Every move remembers where it comes from. The constants are at the
  top of `src/core/repertoireBuilder.ts`. A preview shows the number of moves, the estimated share of
  games that stay inside the repertoire, and lets the user remove branches or swap a move.
- **Gaps in your repertoire** (on an opening's page) walks the tree, asks Lichess what is played at the
  user's level, and lists positions over 2 % where the repertoire has no answer. *Fill in* uses the
  same move choice as the builder; the new moves become cards in Train.
- Explorer answers are cached in SQLite for 30 days, are asked for one at a time with a pause, and a
  "too many requests" answer makes the app wait a minute and carry on.
- **The app offers to build on.** When one of the user's lines ends in a position that real games at the
  user's level reach often and go on from, the app says so ("Your line stops here, but the game goes on.
  White usually plays: 2.dxe5 (78 %) ...") with *Build on from here*, *Not now* and *My line should stop
  here*. It shows in Learn when a line is complete, on the receipt after an import of a short line, as a
  note on the opening's page and a *Can be extended* mark on My repertoire (and a count on Home), and as
  one line after a training session. *Build on from here* starts the repertoire builder at that position
  (same move choice, engine check and preview as the guide; the level and thoroughness come from Settings
  and are asked once) and adds the new moves to the same opening, leaving cards and progress alone.
  *My line should stop here* is stored per opening (`opening_stop`, by position) and never suggested or
  counted as a gap again; it can be removed on the opening's page. Not signed in, only stored answers
  are used and short lines get a hint to sign in; with no net there is no offer and no error. Everything
  runs in the background and never delays Learn or Drill. Thresholds (`src/core/extend.ts`): the position
  is reached in at least 2 % of the games, at least 50 games are played from it, at most 3 moves are named,
  a repertoire covering under 50 % "can be extended", up to 8 of the user's own moves are added at a time.
  Coverage = the share of games that reach a position where the repertoire has a move or the user stopped
  on purpose; figures are stored (`opening_coverage`) and refreshed after 7 days or when the tree changes.
- An optional **evaluation bar** in Learn mode (Settings, off by default).

### Chess engine

Stockfish 19 as **WebAssembly, the "lite" single-threaded build** from
[stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0, compatible with this project's
AGPL-3.0), in `public/stockfish/` with its licence text, running in a Web Worker so the screen never
freezes. The multi-threaded build needs `SharedArrayBuffer`, which requires special HTTP headers
(cross-origin isolation); the desktop web view does not offer it (`repmaster --engine-selftest` reports
`sab=undefined` on WebKitGTK), so the single-threaded build is the one that works everywhere. The lite
net is far stronger than any human and loads in a fraction of a second (1.8 MB). `src/core/engine.ts`
is the only place that knows UCI; the rest of the app uses `analyse()`, which tests replace with a mock.

`repmaster --engine-selftest` starts the app, runs the engine on a mate in one inside the system web
view, prints `ENGINE-SELFTEST OK ...` and exits: a way to check an installed or freshly built app.

## Curated authors

The app suggests a short list of Lichess study authors (`src/data/curated-authors.json`). The list that comes with the app is used as it is. The app never fetches the list on its own: in Settings, "Check for an updated author list" fetches it once, when you ask. The address (`CURATED_AUTHORS_URL` in `src/core/config.ts`) points at a git tag, `authors-v3`, not at `main`, so a fetched list is always one that was reviewed at the time the tag was set. When the list is updated, move the tag to the commit with the new list. A file that cannot be read is never used, and a failed check leaves the list in use unchanged.

## Linux packages

`pnpm tauri build` produces `.deb`, `.rpm`, an AppImage and a pacman package. **On Debian, Ubuntu and
Linux Mint the `.deb` is recommended** (`sudo apt install ./repmaster_1.0.0-beta.10_amd64.deb`).

### Which Linux versions

The packages on GitHub are built on **Ubuntu 22.04** and need glibc 2.35 or newer. Tried so far:

| Package | Tried on | How |
| --- | --- | --- |
| `.deb` | Ubuntu 22.04 and 24.04 (containers) | installed with apt, engine self-test and start on a virtual screen |
| `.rpm` | Fedora 45 (container) | installed with dnf, engine self-test and start on a virtual screen |
| AppImage | Linux Mint 22.3 (a real installation) | engine self-test and start on a virtual screen |
| AppImage | Ubuntu 22.04 and 24.04 (containers) | unpacked, engine self-test and start on a virtual screen |

The AppImage uses the system's graphics libraries, among them `libGLESv2.so.2` (package `libgles2` on Ubuntu and Mint).
Desktop installations have it; a minimal system may not. None of the tests covers graphics hardware.

The builds move to a newer system when GitHub retires the Ubuntu 22.04 runner (2027-04-17).

A downloaded AppImage must be made executable first (`chmod +x repmaster_*.AppImage`);
`pnpm release:download` does that. The AppImage's runtime has the FUSE library built in; it needs a `fusermount` or `fusermount3` program
(package `fuse3` or `fuse`, present on Mint), **not** `libfuse2`. If it still does not start:

- With **AppImageLauncher** installed, starting any AppImage opens its *Desktop Integration* window
  first and nothing else happens until you answer it (*Run once* or *Integrate and run*). This is what
  looked like "does not start" while testing here. To skip it: `APPIMAGELAUNCHER_DISABLE=1 ./repmaster_*.AppImage`.
- Without FUSE at all: `./repmaster_*.AppImage --appimage-extract-and-run` (or `APPIMAGE_EXTRACT_AND_RUN=1`).
- Building the AppImage can hang at the `linuxdeploy` step when AppImageLauncher's binfmt handler
  intercepts it; build with `APPIMAGE_EXTRACT_AND_RUN=1 pnpm tauri build`.

## Packages built on GitHub

CI (`.github/workflows/ci.yml`) checks every push and pull request to `main` on Linux and Windows. The
workflow *Build packages* (`.github/workflows/build.yml`) is started by hand (`gh workflow run build.yml`)
and builds `.deb`, `.rpm`, AppImage, a Windows installer (NSIS, `.exe`) and a signed Android APK, with one `SHA256SUMS` for all
of them and a build provenance attestation for each. Nothing is released by the workflow; the files are kept as a workflow
artifact for 30 days. Only the APK is signed, with the project's release key (see [Android](#android)).

For the version 1.0.0-beta.10 the files are `repmaster_1.0.0-beta.10_amd64.deb`, `repmaster-1.0.0-beta.10-1.x86_64.rpm`,
`repmaster_1.0.0-beta.10_amd64.AppImage`, `RepMaster_1.0.0-beta.10_x64-setup.exe` and `repmaster_1.0.0-beta.10_android.apk`. The version inside the `.deb` is
`1.0.0~beta.10` and inside the `.rpm` `1.0.0~beta.10`, so both sort before 1.0.0. An MSI is not built: it allows only numeric
pre-release labels.

```
pnpm release:download   # latest successful build on main into dist/release, checksums verified (needs gh)
```

`dist/` is emptied by every build of the app, so copy the files elsewhere if you want to keep them.

A GitHub release is made by hand from those files, the APK along with the others:

```
pnpm release:download
gh release create v<version> --prerelease --title "RepMaster <version>" --notes "..." dist/release/*
```

The Windows installer (NSIS, `.exe`) of **1.0.0-beta.2** has been tried on **Windows 11**. It is not signed, so Windows will
warn before running it.

## Android

RepMaster also runs on Android 7.0 or newer, phones and tablets (`dk.henrikjuhl.repmaster`). There is no iOS version, and it
is not on Google Play or F-Droid: the APK is a file on the GitHub releases.

### Installing

1. Download `repmaster_<version>_android.apk` from the [releases](https://github.com/travisdk/RepMaster/releases) on the phone.
2. Open the file. Android asks you to allow installing unknown apps from the browser or file manager you used; allow it, and
   turn it off again afterwards if you like.

To check the file on a computer before installing it:

```
sha256sum -c SHA256SUMS --ignore-missing
gh attestation verify repmaster_<version>_android.apk --repo travisdk/RepMaster
```

The first compares the file with the release's checksum list. The second shows that the file was built by this repository's
workflow on GitHub, from a given commit (it works the same for the other packages).

For updates, add `https://github.com/travisdk/RepMaster` to [Obtainium](https://github.com/ImranR98/Obtainium), which watches
the GitHub releases (turn on "include prereleases" while the versions are betas).

The app asks for **one permission: internet**. It can
[synchronise with the desktop app](#synchronisation-between-your-own-devices) over your own Wi-Fi.

### Offline and online

| Works without a network | Needs the network |
| --- | --- |
| Starting the app, with all fonts, icons, pieces and sounds | Opening a Lichess study or chapter link |
| Your repertoire, Learn, Drill | "What is played here", building a repertoire, finding gaps |
| Tactics puzzles | Master games (except the starred ones) |
| Analysis and playing against the computer (Stockfish) | Fetching your Lichess and Chess.com games |
| Opening catalogue and Wikibooks texts | Signing in, and finding studies by the curated authors |
| Importing PGN files, backup and restore | |

Without a network the last column shows a message or what is already saved. Looking for studies starts again by itself within
about 30 seconds of the network coming back.

### How it differs from the desktop app

- Signing in with Lichess opens the browser, which returns to the app through `dk.henrikjuhl.repmaster://oauth`. A personal
  token can be pasted in Settings instead.
- There is no system keychain to use, so the sign-in is kept in a file in the app's own folder, which is left out of Android's cloud backup.
- Files are saved and opened through Android's own dialogs. Restoring replaces what is there without first saving a copy, so
  make a backup first if you want to be able to go back.
- A long press on a move in the tree opens its menu. The back button or gesture closes an open menu, then goes back a page.

### Building it

Needed (versions used here; Linux):

1. JDK 17 (for example [Eclipse Temurin](https://adoptium.net/)).
2. The Android [command line tools](https://developer.android.com/studio#command-line-tools-only), unpacked to
   `$ANDROID_HOME/cmdline-tools/latest`, and then:
   `sdkmanager "platform-tools" "platforms;android-37.0" "build-tools;36.0.0" "ndk;28.2.13676358"`
3. The Rust targets: `rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`
4. The environment variables:

```
export JAVA_HOME=$HOME/Android/jdk
export ANDROID_HOME=$HOME/Android/Sdk
export NDK_HOME=$ANDROID_HOME/ndk/28.2.13676358
export PATH=$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH
```

See also [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/). Then:

```
pnpm tauri android build --apk --target x86_64 aarch64 armv7   # signed APK, in src-tauri/gen/android/app/build/outputs/apk/
pnpm tauri android dev                                          # on a connected device or emulator
```

The project in `src-tauri/gen/android` was made with `pnpm tauri android init` and is committed, with these changes by hand:
`MainActivity.kt` (safe areas, back, colour of the system bars), `AndroidManifest.xml` (only the internet permission, no cloud
backup), `app/build.gradle.kts` (signing, and `versionCode` from the version: 1.0.0-beta.10 is 1000010, 1.0.0 is 1000099) and
the icons (`pnpm tauri icon assets/logo/android-icon.json -o <folder>`, then copy `<folder>/android/*` to `app/src/main/res/`). The target SDK is 36 and `ACCESS_LOCAL_NETWORK` is removed from the manifest, so
that sync needs no permission of its own (see [docs/sync.md](docs/sync.md#android)).

The self-test of the bundled engine: `adb shell am start -a android.intent.action.VIEW -d dk.henrikjuhl.repmaster://selftest`;
the result is in `adb logcat` of a debug build.

### The release key

Android only updates an app with a file signed by the same key. **If the key is lost, people who have the app can never update
it**; they would have to remove it and lose their data. The key is kept outside the repository, in `~/.repmaster-android/`
(`repmaster-release.jks` and `keystore.properties` with the password). Keep a copy of both somewhere safe, and never commit them.
The build reads `~/.repmaster-android/keystore.properties` (or the file named by `REPMASTER_KEYSTORE_PROPERTIES`); without it
the APK is left unsigned.

For the workflow on GitHub, the key is put in two repository secrets:

```
base64 -w0 ~/.repmaster-android/repmaster-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 --repo travisdk/RepMaster
sed -n 's/^storePassword=//p' ~/.repmaster-android/keystore.properties | tr -d '\n' | gh secret set ANDROID_KEYSTORE_PASSWORD --repo travisdk/RepMaster
```

## Data and credits

Everything below is generated by scripts and **committed**, so the app works offline and nothing
has to be run when building the app.

| What | Source | License |
| --- | --- | --- |
| Opening names and lines | [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) | CC0-1.0 |
| Position explanations | [Wikibooks: Chess Opening Theory](https://en.wikibooks.org/wiki/Chess_Opening_Theory) | CC BY-SA 4.0 (text shortened and cleaned; see `src/data/wikibooks/LICENSE`) |
| Tactics puzzles | [Lichess puzzle database](https://database.lichess.org/#puzzles) | CC0 |
| Chess engine | [Stockfish](https://stockfishchess.org/) 19 via [stockfish.js](https://github.com/nmrugg/stockfish.js) (WebAssembly) | GPL-3.0 (`public/stockfish/LICENSE-GPL-3.0.txt`) |
| What is played (explorer) | Lichess opening explorer, asked live and cached for 30 days on the user's computer | Lichess terms; not stored in the repository |
| Your own Chess.com games | Chess.com Published-Data API, only when you ask for them | Chess.com's terms; kept on your computer, not in the repository |
| Studies | Lichess, by their authors | shown with credit and a link; never copied into the app's files |

### Generating the data again

```
pnpm data:wikibooks   # src/data/wikibooks/positions.json
pnpm data:puzzles     # src/data/puzzles/
```

`data:wikibooks` fetches the book through the MediaWiki API, one page at a time with a pause, with
a descriptive User-Agent (set `REPMASTER_CONTACT` to the project's repository URL) and respecting
`maxlag` and `Retry-After`. It plays the moves in each page title to get the position (so
transpositions find the text too), cleans the HTML to short prose (no templates, tables, diagrams,
references, edit links or navigation boxes; about 1200 characters at most; stubs are skipped) and
records title, URL and revision of every page. Raw pages are cached in `scripts/.cache/` (not
committed), so an interrupted run continues where it stopped.

`data:puzzles` downloads `lichess_db_puzzle.csv.zst` once into `scripts/.cache/` (about 300 MB), and
streams it through the `zstd` tool (install it first), never holding the file in memory. It keeps
puzzles whose `OpeningTags` match an opening in the catalog: the most popular ones with a fair
number of plays, spread over rating bands and both colours, at most 60 per variant and 300 per
family, in one small file per family (`src/data/puzzles/fam-*.json`, under 8 MB in total).
