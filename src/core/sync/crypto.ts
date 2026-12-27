/**
 * The cryptography of the sync between two devices (see docs/sync.md). Nothing is made here: pairing is SPAKE2 from
 * RustCrypto, run in Rust (src-tauri/pake) and reached through `Pake`; key derivation and encryption are WebCrypto's.
 */

const text = new TextEncoder();
const untext = new TextDecoder();

export const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export function unhex(s: string): Uint8Array<ArrayBuffer> {
  if (s.length % 2 || /[^0-9a-f]/.test(s)) throw new Error('not hex');
  return Uint8Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(2 * i, 2 * i + 2), 16));
}
export const random = (n: number): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(n));

/** A code of six digits, every one equally likely. */
export function newCode(): string {
  const limit = 4_294_000_000; // the largest multiple of 1 000 000 below 2^32
  let n: number;
  do n = crypto.getRandomValues(new Uint32Array(1))[0]!;
  while (n >= limit);
  return String(n % 1_000_000).padStart(6, '0');
}

export type Side = 'ask' | 'answer';

/** The key exchange on a shared password (SPAKE2). The code is never sent; see src-tauri/pake. */
export interface Pake {
  /** `askId` and `answerId` must be the same on both sides. */
  start(side: Side, code: string, askId: string, answerId: string): Promise<{ id: number; message: string }>;
  /** The shared key (hex) from the other side's message; once per exchange. */
  finish(id: number, theirs: string): Promise<string>;
}

export interface Pairing {
  /** Proof to send, that this side got the same key. */
  mine: string;
  /** What the other side's proof must be. */
  theirs: string;
  /** The pair's lasting key (32 bytes, hex). */
  key: string;
}

/**
 * The proofs and the pair's key from the exchange's shared key. `context` is what both sides know about each other
 * (the link and both names): a difference gives different keys.
 */
export async function pairing(side: Side, shared: string, context: string[]): Promise<Pairing> {
  const secret = unhex(shared);
  const [a, b, key] = await Promise.all(['confirm-ask', 'confirm-answer', 'pair-key'].map(async (info) => hex(await derive(secret, JSON.stringify(context), info))));
  return { mine: side === 'ask' ? a! : b!, theirs: side === 'ask' ? b! : a!, key: key! };
}

async function derive(secret: Uint8Array<ArrayBuffer>, salt: string, info: string): Promise<Uint8Array<ArrayBuffer>> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: text.encode(salt), info: text.encode(info) }, base, 256));
}

/** Compare two proofs in a time that does not depend on where they differ. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * One side of an encrypted conversation: AES-256-GCM with a key for each direction, made from the pair's key and both
 * sides' random numbers, so nothing from an earlier conversation can be played again. Messages are numbered; each one
 * is taken only in its turn.
 */
export interface Channel {
  seal(value: unknown): Promise<string>;
  /** Throws when the message was changed, repeated, left out or made with another key. */
  open(box: string): Promise<unknown>;
}

export async function channel(side: Side, pairKey: string, askNonce: string, answerNonce: string): Promise<Channel> {
  const key = async (direction: Side) =>
    crypto.subtle.importKey('raw', await derive(unhex(pairKey), `${askNonce}|${answerNonce}`, `repmaster-sync/${direction}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const [send, receive] = await Promise.all([key(side), key(side === 'ask' ? 'answer' : 'ask')]);
  let sent = 0;
  let received = 0;
  const iv = (n: number) => {
    const v = new Uint8Array(12);
    new DataView(v.buffer).setUint32(8, n);
    return v;
  };
  return {
    async seal(value) {
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(sent++) }, send, text.encode(JSON.stringify(value)));
      return toBase64(new Uint8Array(sealed));
    },
    async open(box) {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv(received) }, receive, fromBase64(box));
      received++;
      return JSON.parse(untext.decode(plain)) as unknown;
    },
  };
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
