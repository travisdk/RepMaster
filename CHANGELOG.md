# Changelog

## 1.0.0-beta.10

- A larger board on tablets, laptops and large screens: it takes more of the window's height and is no longer capped in width.
- In wide, low windows the top bar and page head are lower, and the clocks of a game stand beside the board.
- In such windows "You are in" may be below the edge of the screen; scroll to see it.
- A game chosen in Games is still open when you come back from another tab. Click "Games" again for the list.

## 1.0.0-beta.9

- The version number is shown in small text under the name in the top bar (not in windows narrower than 480 px).

## 1.0.0-beta.8

- Analysis: go to an opening by name or ECO code, with its moves; "Analyse this position" brings the moves too.
- Forms and questions that a click opens are dialogs, sheets on a phone or small menus at the button.
- The computer's arrows are one colour, ranked by width and strength, side by side when they would cover each other; the
  line pointed at shows its arrow. All three, only the best or none.

## 1.0.0-beta.7

- Synchronisation between your own devices over the local network, without an account or a cloud.
- Sub-openings and groups, a choice when an import has other moves than yours, and "My mistakes": the mistakes you repeat
  in your own games. Several chapters can be imported at once.
- Fetching, indexing, syncing and analysis go on where they were after the screen has been off or the computer asleep.
  The screen stays on while a sync or a fetch you started is running.
- Backups hold no keys and no sign-in: after a restore, sign in again.
- Settings: the columns start on the same line.

## 1.0.0-beta.6

- RepMaster is now also an Android app, delivered as a signed APK. All packages have a build provenance attestation.
- The repertoire tree with set aside and delete, a focus view and a right-click menu; building from your own moves; line
  overview and line picking for Drill; no duplicate openings on import or build.
- Your own games from Chess.com. Captured pieces, dark theme and colours, tooltips, wider layouts.
- Readable board coordinates, also on small boards.

## 1.0.0-beta.5

- The Linux `.deb` and `.rpm` launcher entry points to the app icon with its full path, so the icon shows in the
  application menu without depending on the icon theme cache. No other changes compared with 1.0.0-beta.4.

## 1.0.0-beta.4

- No changes to the app compared with 1.0.0-beta.3. A new build to test the packages and the CI.

## 1.0.0-beta.3

- Renamed to RepMaster, with a new logo and the identifier `dk.henrikjuhl.repmaster`. On the first start your repertoire,
  training, games and settings are copied from the ChessBloom (or ZugWerk) folders, and the Lichess login is moved to the new
  name. The old folders are left as they are.

## 1.0.0-beta.2

- The Linux packages are now built on Ubuntu 22.04. The 1.0.0-beta.1 AppImage needed GLIBC 2.43 and did not start on
  Linux Mint 22 and other systems with an older glibc.

## 1.0.0-beta.1

RepMaster 1.0. It is a work in progress: more features will be added along the way.
