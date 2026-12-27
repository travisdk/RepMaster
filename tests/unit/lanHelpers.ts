/** Devices for the tests of the sync over the network: the data of syncHelpers with keys, a host and real sockets. */
import { createServer, connect } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { SyncHost } from '../../src/core/sync/protocol';
import type { HostOptions, KeyStore, PairedDevice, Transport } from '../../src/core/sync/protocol';
import { nodePake } from './pakeHelper';
import type { Device } from './syncHelpers';

export function memoryKeys(): KeyStore & { all: Map<string, string> } {
  const all = new Map<string, string>();
  return {
    all,
    get: async (k) => all.get(k) ?? null,
    set: async (k, v) => void all.set(k, v),
    delete: async (k) => void all.delete(k),
  };
}

export function hostFor(d: Device, extra: Partial<HostOptions> = {}) {
  const keys = memoryKeys();
  let paired: PairedDevice[] = [];
  const host = new SyncHost({
    data: d.repos.sync,
    keys,
    pake: nodePake,
    name: 'Desk',
    devices: {
      list: async () => paired,
      save: async (device) => void (paired = [...paired.filter((p) => p.link !== device.link), device]),
    },
    ...extra,
  });
  return { host, keys, paired: () => paired, unpair: (link: string) => void (paired = paired.filter((p) => p.link !== link)) };
}

/** The framing of src-tauri/src/lansync.rs: four bytes of length, then the text; one message per connection. */
function frame(text: string): Buffer {
  const body = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}

function readFrame(socket: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    let got = Buffer.alloc(0);
    socket.on('data', (part: Buffer) => {
      got = Buffer.concat([got, part]);
      if (got.length >= 4 && got.length >= 4 + got.readUInt32BE(0)) resolve(got.subarray(4, 4 + got.readUInt32BE(0)).toString('utf8'));
    });
    socket.on('error', reject);
    socket.on('close', () => reject(new Error('closed')));
  });
}

export async function listen(host: SyncHost) {
  const server = createServer((socket) => {
    void readFrame(socket)
      .then((text) => host.handle(text))
      .then((reply) => socket.end(frame(reply)))
      .catch(() => socket.destroy());
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const transport: Transport = async (message) => {
    const socket = connect(port, '127.0.0.1');
    socket.write(frame(message));
    try {
      return await readFrame(socket);
    } finally {
      socket.destroy();
    }
  };
  return { transport, close: () => new Promise<void>((done) => void server.close(() => done())) };
}
