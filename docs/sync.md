# Synchronisation between your own devices

"Sync now" makes two of your own devices end up with the same openings, training and analyses. It works over the local
network only: no account, no cloud, no server on the internet. What is carried and how two versions are merged is in the
[README](../README.md#synchronisation-between-your-own-devices); the merge itself is in `src/core/sync/`.

## Who does what

A desktop app (Linux or Windows) **answers**. Another device (Android, or a second desktop) **asks**. One conversation
goes both ways. Two phones each sync with the desktop, not with each other.

The answering side is off until the user turns it on in Settings. It then listens on TCP port **47615** while the app is
open. Connections are dropped unless both ends have a private, link-local or loopback IPv4 address. A firewall on the
computer must let that port in from the local network.

## Android

The asking side connects from Rust, not from the page, so the app needs no opening for unencrypted web traffic.

The app asks for the internet permission only. From target SDK 37 on, Android 17 also requires
`ACCESS_LOCAL_NETWORK` to reach another device on the local network; without it connections just time out. The app
therefore targets SDK 36, where the internet permission includes this, and removes that permission from the manifest
(Tauri's library declares it). This is a transitional rule of Android's: raising the target to 37 later means asking the
user for the permission.

## Transport

One TCP connection carries one message and its answer. Each is four bytes of length (big-endian) and then that much
UTF-8 text, at most 4 MiB. The Rust side (`src-tauri/src/lansync.rs`) only carries the text; the page does the rest
(`src/core/sync/protocol.ts`). Every message is a JSON object with `v: 1`. An error is answered as
`{"error": "..."}`: `code`, `locked`, `noPairing`, `unknown`, `update` or `broken`.

## Pairing

The answering side shows a random 6-digit code. It works once, for 5 minutes. After 5 wrong codes pairing is refused
for 5 minutes.

The two sides run **SPAKE2** (RustCrypto's `spake2` 0.4, Ed25519 group, MIT or Apache-2.0), a key exchange built on a
shared password. It runs in Rust on both sides (`src-tauri/pake`); the page only carries the messages. The code is never
sent. Someone who records the traffic, or poses as one of the devices, gets nothing to test codes against offline: each
guess needs a new exchange with the real device. The exchange's own names are the pair's id and `repmaster-desktop`.

1. `pair1 {link, name, x}` → `{y, name, sid}`. `link` is a random id for the new pair, `x` and `y` are SPAKE2's messages.
2. `pair2 {sid, proof}` → `{proof}`. The asking side proves first that it got the same key; only then does the answering
   side send its own proof.

The proofs and the pair's 32-byte key are derived with WebCrypto's HKDF-SHA-256 from SPAKE2's key, with the pair's id
and both devices' names as salt, so that both sides must also agree on who they are talking to.

The unit and end-to-end tests run the same Rust code, built as a small program (`src-tauri/pake/src/main.rs`), so they
need `cargo`. No cryptography is written in this project: SPAKE2 is RustCrypto's, the rest WebCrypto's.

## Where the keys are

Each side keeps the pair's key under `sync-key:<link>`: in the system's keychain where there is one, otherwise (Android,
or a Linux without a keychain) in `secrets.json` in the app's own folder, readable by the user only. The Lichess sign-in
is kept the same way. Neither is ever in the data file, so **a backup holds no key and no sign-in**: they are moved out
of the data of earlier versions at start and again before a backup is made. After a restore the stored keys and the
sign-in are forgotten and the pairings removed, so the user pairs again and signs in to Lichess again.

## A sync

1. `hello {link, nonce}` → `{sid, nonce}`. An unknown or removed `link` is answered with `unknown`.
2. From here on every message is `{t: "msg", sid, box}`. `box` is AES-256-GCM with a key per direction, derived from the
   pair's key and both nonces, and a counter as IV. A changed, repeated or reordered message is refused.
3. Inside the boxes:
   - `who {packVersion}` → the other device's id and name.
   - `begin {chunks, since}`: how many pieces follow, and the answering side's change number the asker already has.
   - `up {part}` for each piece of the asker's change pack (256 K characters each).
   - `down {i}` for each piece of the answering side's pack, made before anything of the asker's is merged.
   - `commit` → `{changed}`: the answering side merges. Then the asking side merges.

A device with another pack version is refused (`update`).

**If the connection is lost** before `commit` arrives, nothing is changed on either side. Each side merges in one
transaction. If only the answer to `commit` is lost, the answering side has the changes and the asking side does not
yet; the next sync starts over and brings them together.

**What is remembered.** Each device keeps, per other device id, the change numbers last exchanged (`sync_peer`). A
restored backup gives a device a new id and clears them, so its next sync is a full one. Changes received from the other
device are sent back once in the following sync; merging them again changes nothing.
