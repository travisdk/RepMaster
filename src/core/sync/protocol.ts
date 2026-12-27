/**
 * Pairing and syncing between two devices (see docs/sync.md). One side answers (a desktop app), the other asks. The
 * transport carries one message of text each way at a time and knows nothing of what is in it.
 */
import { channel, hex, newCode, pairing, random, sameText } from './crypto';
import type { Channel, Pairing, Pake } from './crypto';
import { PACK_VERSION } from './pack';
import type { SyncPack } from './pack';
import { canonical, recordId } from './record';

export const PROTOCOL = 1;
export const CODE_MINUTES = 5;
export const MAX_WRONG_CODES = 5;
export const LOCK_MINUTES = 5;
/** Characters of a pack in one message. */
export const CHUNK = 256 * 1024;
/** The most one pack may be, in characters: far beyond any real repertoire. */
const MAX_PACK = 200 * 1024 * 1024;
const SESSION_MS = 10 * 60_000;
const MAX_SESSIONS = 8;

export type SyncProblem = 'unreachable' | 'code' | 'locked' | 'noPairing' | 'unknown' | 'update' | 'broken';

export const MAX_NAME = 60;
/** The answering side's fixed name in the key exchange; the devices' own names are bound into the keys. */
const ANSWER_ID = 'repmaster-desktop';

export class SyncError extends Error {
  constructor(
    readonly problem: SyncProblem,
    message: string = problem,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

/** Send one message to the answering side and get its answer. */
export type Transport = (message: string) => Promise<string>;

/** What the protocol needs of the data (Repos.sync gives it). */
export interface SyncData {
  deviceId(): Promise<string>;
  changesSince(since: number): Promise<SyncPack>;
  merge(text: string): Promise<number>;
  peer(deviceId: string): Promise<{ sent: number; received: number }>;
  setPeer(deviceId: string, state: { sent: number; received: number }): Promise<void>;
}

/** A device this one is paired with. `link` names the pair; its key is kept in the safe store. */
export interface PairedDevice {
  link: string;
  name: string;
  lastSynced: number | null;
}

export const keyName = (link: string): string => `sync-key:${link}`;

export interface KeyStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

type Message = Record<string, unknown>;

const str = (m: Message, key: string): string => {
  const v = m[key];
  if (typeof v !== 'string') throw new SyncError('broken', `no ${key}`);
  return v;
};
const num = (m: Message, key: string): number => {
  const v = m[key];
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw new SyncError('broken', `no ${key}`);
  return v as number;
};
const parse = (message: string): Message => {
  try {
    const m = JSON.parse(message) as Message;
    if (m && typeof m === 'object') return m;
  } catch {
    /* below */
  }
  throw new SyncError('broken', 'not a message');
};

export const chunks = (s: string, size = CHUNK): string[] => Array.from({ length: Math.max(1, Math.ceil(s.length / size)) }, (_, i) => s.slice(i * size, (i + 1) * size));

/** The records of `mine` that the other side does not already have just like that. */
function without(mine: SyncPack, theirs: SyncPack): SyncPack {
  const same = (r: SyncPack['records'][number]) => `${r.stamp}|${r.deleted}|${r.epoch}|${r.review}|${canonical(r.data)}`;
  const has = new Map(theirs.records.map((r) => [recordId(r.kind, r.key), same(r)]));
  return { ...mine, records: mine.records.filter((r) => has.get(recordId(r.kind, r.key)) !== same(r)) };
}

// ---------------------------------------------------------------- the answering side

export interface HostOptions {
  data: SyncData;
  keys: KeyStore;
  pake: Pake;
  /** This device's name, shown on the other one. */
  name: string;
  devices: {
    list(): Promise<PairedDevice[]>;
    save(device: PairedDevice): Promise<void>;
  };
  now?: () => number;
  chunkSize?: number;
  /** A device was paired or has synced: the screen has something new to show. */
  onChange?: (what: 'paired' | 'synced') => void;
}

export interface PairingCode {
  code: string;
  expires: number;
}

interface PairingSession {
  expires: number;
  device: string;
  name: string;
  keys: Pairing;
}

interface Session {
  expires: number;
  link: string;
  channel: Channel;
  upload: string[];
  size: number;
  expected: number;
  since: number;
  /** The answer to send, in pieces, and the change number it reaches. */
  answer: string[];
}

export class SyncHost {
  private code: PairingCode | null = null;
  private wrong = 0;
  private lockedUntil = 0;
  private pairings = new Map<string, PairingSession>();
  private sessions = new Map<string, Session>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;

  constructor(private readonly options: HostOptions) {
    this.now = options.now ?? Date.now;
  }

  /** Show a new code; it replaces the one before and can be used once. */
  addDevice(): PairingCode {
    this.pairings.clear();
    this.code = { code: newCode(), expires: this.now() + CODE_MINUTES * 60_000 };
    return this.code;
  }

  stopAdding(): void {
    this.code = null;
    this.pairings.clear();
  }

  /** How long pairing is still refused after too many wrong codes (0: not locked). */
  lockedFor(): number {
    return Math.max(0, this.lockedUntil - this.now());
  }

  /** Forget a paired device: it is refused from now on. */
  async remove(link: string): Promise<void> {
    for (const [id, s] of this.sessions) if (s.link === link) this.sessions.delete(id);
    await this.options.keys.delete(keyName(link));
  }

  /** Answer one message. Messages are handled one at a time. Never throws. */
  handle(message: string): Promise<string> {
    const answer = this.queue.then(async () => {
      try {
        return JSON.stringify(await this.answer(parse(message)));
      } catch (e) {
        if (!(e instanceof SyncError)) console.error('Sync failed', e);
        return JSON.stringify({ error: e instanceof SyncError ? e.problem : 'broken', ...(e instanceof SyncError && e.problem === 'locked' ? { retryMs: this.lockedFor() } : {}) });
      }
    });
    this.queue = answer;
    return answer;
  }

  private sweep(): void {
    const now = this.now();
    for (const map of [this.pairings, this.sessions]) {
      for (const [id, s] of map) if (s.expires <= now) map.delete(id);
      while (map.size >= MAX_SESSIONS) map.delete(map.keys().next().value!);
    }
    if (this.code && this.code.expires <= now) this.stopAdding();
  }

  private async answer(m: Message): Promise<Message> {
    if (m.v !== PROTOCOL) throw new SyncError('update');
    this.sweep();
    if (m.t === 'pair1') return this.pair1(m);
    if (m.t === 'pair2') return this.pair2(m);
    if (m.t === 'hello') return this.hello(m);
    if (m.t === 'msg') return this.message(m);
    throw new SyncError('broken', 'unknown message');
  }

  private async pair1(m: Message): Promise<Message> {
    if (this.lockedFor() > 0) throw new SyncError('locked');
    if (!this.code) throw new SyncError('noPairing');
    const link = str(m, 'link');
    const name = str(m, 'name').slice(0, MAX_NAME);
    if (!/^[0-9a-f]{32}$/.test(link)) throw new SyncError('broken', 'link');
    const exchange = await this.options.pake.start('answer', this.code.code, link, ANSWER_ID);
    const shared = await this.options.pake.finish(exchange.id, str(m, 'x')).catch(() => {
      throw new SyncError('broken', 'key exchange');
    });
    const keys = await pairing('answer', shared, [link, name, this.options.name]);
    this.sweep();
    const sid = hex(random(16));
    this.pairings.set(sid, { expires: this.code!.expires, device: link, name, keys });
    return { y: exchange.message, name: this.options.name, sid };
  }

  private async pair2(m: Message): Promise<Message> {
    if (this.lockedFor() > 0) throw new SyncError('locked');
    const session = this.pairings.get(str(m, 'sid'));
    if (!session || !this.code) throw new SyncError('noPairing');
    this.pairings.delete(str(m, 'sid')); // one guess per exchange
    if (!sameText(str(m, 'proof'), session.keys.theirs)) {
      if (++this.wrong >= MAX_WRONG_CODES) {
        this.wrong = 0;
        this.lockedUntil = this.now() + LOCK_MINUTES * 60_000;
        this.stopAdding();
        throw new SyncError('locked');
      }
      throw new SyncError('code');
    }
    await this.options.keys.set(keyName(session.device), session.keys.key);
    await this.options.devices.save({ link: session.device, name: session.name, lastSynced: null });
    this.wrong = 0;
    this.stopAdding();
    this.options.onChange?.('paired');
    return { proof: session.keys.mine };
  }

  private async hello(m: Message): Promise<Message> {
    const link = str(m, 'link');
    const known = (await this.options.devices.list()).some((d) => d.link === link);
    const key = known ? await this.options.keys.get(keyName(link)) : null;
    if (!key) throw new SyncError('unknown');
    const nonce = hex(random(16));
    const sid = hex(random(16));
    this.sessions.set(sid, { expires: this.now() + SESSION_MS, link, channel: await channel('answer', key, str(m, 'nonce'), nonce), upload: [], size: 0, expected: 0, since: 0, answer: [] });
    return { sid, nonce };
  }

  private async message(m: Message): Promise<Message> {
    const sid = str(m, 'sid');
    const session = this.sessions.get(sid);
    if (!session) throw new SyncError('broken', 'no session');
    let inner: Message;
    try {
      inner = (await session.channel.open(str(m, 'box'))) as Message;
    } catch {
      this.sessions.delete(sid);
      throw new SyncError('broken', 'message refused');
    }
    let reply: Message;
    try {
      reply = await this.step(sid, session, inner);
    } catch (e) {
      if (!(e instanceof SyncError)) console.error('Sync failed', e);
      this.sessions.delete(sid);
      reply = { error: e instanceof SyncError ? e.problem : 'broken' };
    }
    session.expires = this.now() + SESSION_MS;
    return { box: await session.channel.seal(reply) };
  }

  /**
   * who, begin, up (the other side's pack, in pieces), down (this side's, in pieces), commit. Nothing is changed before
   * commit: a conversation that stops earlier leaves no trace.
   */
  private async step(sid: string, session: Session, m: Message): Promise<Message> {
    const { data, chunkSize } = this.options;
    if (m.op === 'who') {
      if (m.packVersion !== PACK_VERSION) throw new SyncError('update');
      return { deviceId: await data.deviceId(), name: this.options.name, packVersion: PACK_VERSION };
    }
    if (m.op === 'begin') {
      session.expected = num(m, 'chunks');
      session.since = num(m, 'since');
      session.upload = [];
      session.size = 0;
      session.answer = [];
      return { ok: true };
    }
    if (m.op === 'up') {
      const part = str(m, 'part');
      session.size += part.length;
      if (session.upload.length >= session.expected || session.size > MAX_PACK) throw new SyncError('broken', 'too much');
      session.upload.push(part);
      if (session.upload.length < session.expected) return { ok: true };
      const theirs = JSON.parse(session.upload.join('')) as SyncPack;
      // what this side has, before theirs is merged in: merging the two gives the same on both sides
      const mine = without(await data.changesSince(session.since), theirs);
      session.answer = chunks(JSON.stringify(mine), chunkSize);
      return { chunks: session.answer.length };
    }
    if (m.op === 'down') {
      const part = session.answer[num(m, 'i')];
      if (part === undefined) throw new SyncError('broken', 'no such piece');
      return { part };
    }
    if (m.op === 'commit') {
      if (!session.answer.length || session.upload.length !== session.expected) throw new SyncError('broken', 'not all here');
      const changed = await data.merge(session.upload.join(''));
      this.sessions.delete(sid);
      const device = (await this.options.devices.list()).find((d) => d.link === session.link);
      if (device) await this.options.devices.save({ ...device, lastSynced: this.now() });
      this.options.onChange?.('synced');
      return { changed };
    }
    throw new SyncError('broken', 'unknown step');
  }
}

// ---------------------------------------------------------------- the asking side

async function exchange(transport: Transport, message: Message): Promise<Message> {
  let text: string;
  try {
    text = await transport(JSON.stringify({ v: PROTOCOL, ...message }));
  } catch (e) {
    throw new SyncError('unreachable', String(e));
  }
  const reply = parse(text);
  if (typeof reply.error === 'string') throw new SyncError(reply.error as SyncProblem);
  return reply;
}

export interface PairResult {
  link: string;
  /** The answering device's name. */
  name: string;
}

/** Pair with the answering device using the code it shows. The key is put in `keys`. */
export async function pair(transport: Transport, code: string, ownName: string, keys: KeyStore, pake: Pake): Promise<PairResult> {
  const link = hex(random(16));
  ownName = ownName.slice(0, MAX_NAME);
  const mine = await pake.start('ask', code.replace(/\D/g, ''), link, ANSWER_ID);
  const first = await exchange(transport, { t: 'pair1', link, name: ownName, x: mine.message });
  const name = str(first, 'name');
  const shared = await pake.finish(mine.id, str(first, 'y')).catch(() => {
    throw new SyncError('broken', 'key exchange');
  });
  const result = await pairing('ask', shared, [link, ownName, name]);
  const second = await exchange(transport, { t: 'pair2', sid: str(first, 'sid'), proof: result.mine });
  if (!sameText(str(second, 'proof'), result.theirs)) throw new SyncError('code');
  await keys.set(keyName(link), result.key);
  return { link, name };
}

export interface SyncProgress {
  /** 0 to 1. */
  done: number;
}

export interface SyncReceipt {
  name: string;
  /** Things changed here. */
  received: number;
  /** Things changed on the other device. */
  sent: number;
}

/** One sync, both ways, with the device paired as `link`. */
export async function syncWith(
  transport: Transport,
  link: string,
  data: SyncData,
  keys: KeyStore,
  onProgress: (p: SyncProgress) => void = () => undefined,
  chunkSize = CHUNK,
): Promise<SyncReceipt> {
  const key = await keys.get(keyName(link));
  if (!key) throw new SyncError('unknown');
  onProgress({ done: 0 });
  const nonce = hex(random(16));
  const hello = await exchange(transport, { t: 'hello', link, nonce });
  const sid = str(hello, 'sid');
  const secure = await channel('ask', key, nonce, str(hello, 'nonce'));
  const ask = async (inner: Message): Promise<Message> => {
    const reply = await exchange(transport, { t: 'msg', sid, box: await secure.seal(inner) });
    let opened: Message;
    try {
      opened = (await secure.open(str(reply, 'box'))) as Message;
    } catch {
      throw new SyncError('broken', 'answer refused');
    }
    if (typeof opened.error === 'string') throw new SyncError(opened.error as SyncProblem);
    return opened;
  };

  // the other device's id is needed to know what it already has
  const first = await ask({ op: 'who', packVersion: PACK_VERSION });
  if (first.packVersion !== PACK_VERSION) throw new SyncError('update');
  const other = str(first, 'deviceId');
  const state = await data.peer(other);
  const mine = await data.changesSince(state.sent);
  const up = chunks(JSON.stringify(mine), chunkSize);
  await ask({ op: 'begin', chunks: up.length, since: state.received });
  let answer: Message = {};
  for (const [i, part] of up.entries()) {
    answer = await ask({ op: 'up', part });
    onProgress({ done: (0.5 * (i + 1)) / up.length });
  }
  const count = num(answer, 'chunks');
  const down: string[] = [];
  for (let i = 0; i < count; i++) {
    down.push(str(await ask({ op: 'down', i }), 'part'));
    onProgress({ done: 0.5 + (0.4 * (i + 1)) / count });
  }
  const theirs = down.join('');
  const upTo = num(JSON.parse(theirs) as Message, 'upTo');
  // the other side merges first; only when it has said so is anything changed here
  const sent = num(await ask({ op: 'commit' }), 'changed');
  const received = await data.merge(theirs);
  await data.setPeer(other, { sent: mine.upTo, received: upTo });
  onProgress({ done: 1 });
  return { name: str(first, 'name'), received, sent };
}
