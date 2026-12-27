import { describe, expect, it } from 'vitest';
import { channel, newCode, pairing } from '../../src/core/sync/crypto';
import { PACK_VERSION } from '../../src/core/sync/pack';
import { chunks, keyName, LOCK_MINUTES, pair, PROTOCOL, SyncError, syncWith } from '../../src/core/sync/protocol';
import type { Transport } from '../../src/core/sync/protocol';
import { hostFor, listen, memoryKeys } from './lanHelpers';
import { nodePake } from './pakeHelper';
import { contents, createOpening, idOf, nodeAt, records, T0, world } from './syncHelpers';
import type { Device } from './syncHelpers';

const LINES = ['e2e4 e7e5 g1f3 b8c6 f1c4', 'e2e4 c7c5 g1f3 d7d6 d2d4'];

async function setup(options: Parameters<typeof hostFor>[1] = {}) {
  const w = world();
  const desk = await w.device();
  const phone = await w.device();
  const h = hostFor(desk, options);
  const keys = memoryKeys();
  const direct: Transport = (m) => h.host.handle(m);
  return { w, desk, phone, ...h, phoneKeys: keys, direct };
}

async function paired(options: Parameters<typeof hostFor>[1] = {}) {
  const s = await setup(options);
  const { link } = await pair(s.direct, s.host.addDevice().code, 'Phone', s.phoneKeys, nodePake);
  return { ...s, link };
}

const problem = (p: Promise<unknown>) =>
  p.then(
    () => 'no error',
    (e: unknown) => (e instanceof SyncError ? e.problem : String(e)),
  );
const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const state = async (d: Device) => [await records(d), await contents(d)];

describe('cryptography', () => {
  it('makes codes of six digits', () => {
    for (let i = 0; i < 50; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('gives both sides the same key from the same code, and nothing in common from another', async () => {
    const run = async (a: string, b: string, name = 'Desk') => {
      const ask = await nodePake.start('ask', a, 'link', 'desktop');
      const answer = await nodePake.start('answer', b, 'link', 'desktop');
      return [
        await pairing('ask', await nodePake.finish(ask.id, answer.message), ['link', 'Phone', 'Desk']),
        await pairing('answer', await nodePake.finish(answer.id, ask.message), ['link', 'Phone', name]),
      ] as const;
    };
    const [x, y] = await run('123456', '123456');
    expect(x.key).toBe(y.key);
    expect(x.mine).toBe(y.theirs);
    expect(y.mine).toBe(x.theirs);
    // another code, or another idea of who is on the other side
    for (const [p, q] of [await run('123456', '123457'), await run('123456', '123456', 'Someone else')]) {
      expect(p.key).not.toBe(q.key);
      expect(p.mine).not.toBe(q.theirs);
    }
  });

  it('refuses what is not a message of the exchange, and finishes an exchange only once', async () => {
    const side = await nodePake.start('answer', '000000', 'a', 'b');
    await expect(nodePake.finish(side.id, 'abcd')).rejects.toThrow();
    await expect(nodePake.finish(side.id, side.message)).rejects.toThrow();
  });

  it('takes each message once, in order, and only unchanged', async () => {
    const key = 'ab'.repeat(32);
    const a = await channel('ask', key, 'n1', 'n2');
    const b = await channel('answer', key, 'n1', 'n2');
    const first = await a.seal({ n: 1 });
    expect(first).not.toContain('"n"');
    const changed = (first[0] === 'A' ? 'B' : 'A') + first.slice(1);
    await expect(b.open(changed)).rejects.toThrow();
    expect(await b.open(first)).toEqual({ n: 1 });
    await expect(b.open(first)).rejects.toThrow(); // played again
    await expect(a.open(first)).rejects.toThrow(); // sent back the other way
  });
});

describe('pairing', () => {
  it('keeps the same new key on both sides, and the code works once', async () => {
    const s = await setup();
    const { code } = s.host.addDevice();
    const sent: string[] = [];
    const listening: Transport = async (m) => {
      sent.push(m);
      const reply = await s.direct(m);
      sent.push(reply);
      return reply;
    };
    const result = await pair(listening, code, 'Phone', s.phoneKeys, nodePake);
    expect(result.name).toBe('Desk');
    const key = s.phoneKeys.all.get(keyName(result.link))!;
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(s.keys.all.get(keyName(result.link))).toBe(key);
    expect(s.paired()).toEqual([{ link: result.link, name: 'Phone', lastSynced: null }]);
    expect(sent.join()).not.toContain(key);
    expect(await problem(pair(s.direct, code, 'Other', memoryKeys(), nodePake))).toBe('noPairing');
  });

  it('refuses a wrong code and locks for 5 minutes after the fifth', async () => {
    let now = T0;
    const s = await setup({ now: () => now });
    const { code } = s.host.addDevice();
    for (let i = 0; i < 4; i++) expect(await problem(pair(s.direct, wrongCode(code), 'Phone', s.phoneKeys, nodePake))).toBe('code');
    expect(await problem(pair(s.direct, wrongCode(code), 'Phone', s.phoneKeys, nodePake))).toBe('locked');
    const next = s.host.addDevice().code;
    expect(await problem(pair(s.direct, next, 'Phone', s.phoneKeys, nodePake))).toBe('locked');
    expect(s.paired()).toEqual([]);
    expect(s.phoneKeys.all.size).toBe(0);
    now += LOCK_MINUTES * 60_000 + 1;
    expect(await problem(pair(s.direct, s.host.addDevice().code, 'Phone', s.phoneKeys, nodePake))).toBe('no error');
  });

  it('refuses when no code is shown, and after the code has expired', async () => {
    let now = T0;
    const s = await setup({ now: () => now });
    expect(await problem(pair(s.direct, '123456', 'Phone', s.phoneKeys, nodePake))).toBe('noPairing');
    const { code } = s.host.addDevice();
    now += 5 * 60_000 + 1;
    expect(await problem(pair(s.direct, code, 'Phone', s.phoneKeys, nodePake))).toBe('noPairing');
  });
});

describe('syncing', () => {
  it('refuses an unknown device, a removed one and a wrong key', async () => {
    const s = await paired();
    await createOpening(s.phone, 'A', 'white', LINES);
    const before = await state(s.desk);
    const stranger = memoryKeys();
    await stranger.set(keyName('f'.repeat(32)), 'ab'.repeat(32));
    expect(await problem(syncWith(s.direct, 'f'.repeat(32), s.phone.repos.sync, stranger))).toBe('unknown');
    // knows the id of a paired device (it is not secret), but not its key
    await stranger.set(keyName(s.link), 'ab'.repeat(32));
    expect(await problem(syncWith(s.direct, s.link, s.phone.repos.sync, stranger))).toBe('broken');
    s.unpair(s.link);
    await s.host.remove(s.link);
    expect(await problem(syncWith(s.direct, s.link, s.phone.repos.sync, s.phoneKeys))).toBe('unknown');
    expect(await state(s.desk)).toEqual(before);
  });

  it('refuses a changed message and changes nothing', async () => {
    const s = await paired();
    await createOpening(s.phone, 'A', 'white', LINES);
    const before = [await state(s.desk), await state(s.phone)];
    let n = 0;
    const meddling: Transport = (m) => {
      const msg = JSON.parse(m) as { box?: string };
      if (msg.box && ++n === 3) msg.box = (msg.box[0] === 'A' ? 'B' : 'A') + msg.box.slice(1);
      return s.direct(JSON.stringify(msg));
    };
    expect(await problem(syncWith(meddling, s.link, s.phone.repos.sync, s.phoneKeys))).toBe('broken');
    expect([await state(s.desk), await state(s.phone)]).toEqual(before);
  });

  it('refuses a newer pack version from either side', async () => {
    const s = await paired();
    const newer = await s.direct(JSON.stringify({ v: PROTOCOL + 1, t: 'hello' }));
    expect(JSON.parse(newer)).toEqual({ error: 'update' });
    // the version travels inside the encryption, so it is played here with the channel itself
    const hello = JSON.parse(await s.direct(JSON.stringify({ v: PROTOCOL, t: 'hello', link: s.link, nonce: '00' }))) as { sid: string; nonce: string };
    const secure = await channel('ask', s.phoneKeys.all.get(keyName(s.link))!, '00', hello.nonce);
    const reply = JSON.parse(await s.direct(JSON.stringify({ v: PROTOCOL, t: 'msg', sid: hello.sid, box: await secure.seal({ op: 'who', packVersion: PACK_VERSION + 1 }) }))) as { box: string };
    expect(await secure.open(reply.box)).toEqual({ error: 'update' });
  });

  async function different() {
    const t = await paired({ chunkSize: 500 });
    await createOpening(t.desk, 'Desk', 'white', LINES);
    await createOpening(t.phone, 'Phone', 'black', LINES);
    const sync = (transport: Transport) => syncWith(transport, t.link, t.phone.repos.sync, t.phoneKeys, undefined, 500);
    return { ...t, sync };
  }

  it('changes nothing when the connection is lost at any message, and the next sync starts over', async () => {
    const probe = await different();
    let messages = 0;
    await probe.sync(async (m) => ((messages += 1), probe.direct(m)));
    expect(messages).toBeGreaterThan(8);

    // one pair of devices: every broken attempt must leave it as it was, up to and including the commit
    const t = await different();
    const before = [await state(t.desk), await state(t.phone)];
    for (let lost = 1; lost <= messages; lost++) {
      let n = 0;
      const failing: Transport = async (m) => {
        if (++n === lost) throw new Error('gone');
        return t.direct(m);
      };
      expect(await problem(t.sync(failing))).toBe('unreachable');
      expect([await state(t.desk), await state(t.phone)]).toEqual(before);
    }
    await t.sync(t.direct);
    expect(await contents(t.phone)).toBe(await contents(t.desk));
  });

  it('comes right the next time when the answer to the commit is lost', async () => {
    const probe = await different();
    let messages = 0;
    await probe.sync(async (m) => ((messages += 1), probe.direct(m)));

    const t = await different();
    const phoneBefore = await state(t.phone);
    let n = 0;
    const deaf: Transport = async (m) => {
      const reply = await t.direct(m);
      if (++n === messages) throw new Error('gone');
      return reply;
    };
    expect(await problem(t.sync(deaf))).toBe('unreachable');
    expect(await state(t.phone)).toEqual(phoneBefore);
    await t.sync(t.direct);
    expect(await records(t.phone)).toEqual(await records(t.desk));
    expect(await contents(t.phone)).toBe(await contents(t.desk));
  });

  it('splits packs into pieces and reports what changed', async () => {
    expect(chunks('abcdefg', 3)).toEqual(['abc', 'def', 'g']);
    expect(chunks('', 3)).toEqual(['']);
    const s = await paired({ chunkSize: 200 });
    await createOpening(s.desk, 'Æble "Å" 😀', 'white', LINES);
    const ops: number[] = [];
    let messages = 0;
    const receipt = await syncWith(async (m) => ((messages += 1), s.direct(m)), s.link, s.phone.repos.sync, s.phoneKeys, (p) => ops.push(p.done), 200);
    expect(messages).toBeGreaterThan(10);
    expect(receipt).toMatchObject({ name: 'Desk', sent: 0 });
    expect(receipt.received).toBeGreaterThan(10);
    expect(ops).toEqual([...ops].sort((a, b) => a - b));
    expect(await contents(s.phone)).toBe(await contents(s.desk));
    // nothing new: nothing changes
    expect(await syncWith(s.direct, s.link, s.phone.repos.sync, s.phoneKeys)).toMatchObject({ received: 0, sent: 0 });
  });

  it('sends a removal and a later change', async () => {
    const s = await paired();
    await createOpening(s.desk, 'A', 'white', LINES);
    await syncWith(s.direct, s.link, s.phone.repos.sync, s.phoneKeys);
    const id = await idOf(s.phone, 'A');
    await s.phone.repos.openings.deleteBranch(id, (await nodeAt(s.phone, id, 'e2e4 c7c5'))!.id);
    const receipt = await syncWith(s.direct, s.link, s.phone.repos.sync, s.phoneKeys);
    expect(receipt.sent).toBeGreaterThan(0);
    expect(await nodeAt(s.desk, await idOf(s.desk, 'A'), 'e2e4 c7c5')).toBeUndefined();
    expect(await contents(s.phone)).toBe(await contents(s.desk));
  });
});

describe('over real sockets', () => {
  it('brings a desktop and two phones to the same, in any order', async () => {
    const w = world();
    const desk = await w.device();
    const one = await w.device(-3_600_000); // a phone with a slow clock
    const two = await w.device();
    const h = hostFor(desk, { chunkSize: 1000 });
    const server = await listen(h.host);
    const phones = [];
    for (const [i, d] of [one, two].entries()) {
      const keys = memoryKeys();
      const { link } = await pair(server.transport, h.host.addDevice().code, `Phone ${i + 1}`, keys, nodePake);
      phones.push({ d, sync: () => syncWith(server.transport, link, d.repos.sync, keys, undefined, 1000) });
    }
    const [a, b] = phones as [(typeof phones)[number], (typeof phones)[number]];

    await createOpening(desk, 'Desk', 'white', LINES);
    await createOpening(one, 'One', 'black', ['e2e4 c7c6 d2d4 d7d5']);
    await createOpening(two, 'Two', 'white', ['d2d4 d7d5 c2c4']);
    await two.repos.settings.set('newPerDay', 7);
    await a.sync();
    await b.sync();
    await a.sync();

    // changes on all three, then another order
    const onDesk = await idOf(desk, 'Desk');
    await desk.repos.openings.deleteBranch(onDesk, (await nodeAt(desk, onDesk, 'e2e4 c7c5'))!.id);
    await one.repos.openings.rename(await idOf(one, 'Two'), 'Renamed on one');
    await two.repos.analyses.save('Mine', '1. e4 *', T0);
    await b.sync();
    await a.sync();
    await b.sync();

    for (const d of [one, two]) {
      expect(await records(d)).toEqual(await records(desk));
      expect(await contents(d)).toBe(await contents(desk));
    }
    expect((await desk.repos.openings.list()).map((o) => o.name).sort()).toEqual(['Desk', 'One', 'Renamed on one']);
    expect(h.paired().map((p) => p.name)).toEqual(['Phone 1', 'Phone 2']);
    await server.close();
    expect(await problem(a.sync())).toBe('unreachable');
  });
});
