/**
 * The sync between the user's own devices, as the screens see it. On a desktop the app answers paired devices while the
 * setting is on; any device can pair with a computer and sync with it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keyName, pair, SyncError, SyncHost, syncWith } from '../core/sync/protocol';
import type { PairedDevice, PairingCode, SyncProblem, SyncReceipt, Transport } from '../core/sync/protocol';
import { lanPlatform, SYNC_PORT, syncKeys } from '../data/lanSync';
import type { TestLan } from '../data/lanSync';
import { Interrupted, retriedSync } from '../core/resume';
import type { AppLife } from '../core/resume';
import type { Repos } from '../data/repositories';
import { keepScreenOn } from './keepScreenOn';

/** Raw settings: they belong to this device and are never synchronised. */
const ON_KEY = 'syncListen';
const DEVICES_KEY = 'syncDevices';
const COMPUTER_KEY = 'syncComputer';

export interface Computer extends PairedDevice {
  address: string;
  port: number;
}

export type AskProblem = SyncProblem | 'address' | 'interrupted';

export interface LanSync {
  canAnswer: boolean;
  /** Answering side. */
  on: boolean;
  listening: { port: number; address: string | null } | null;
  listenFailed: boolean;
  setOn(on: boolean): Promise<void>;
  devices: PairedDevice[];
  code: PairingCode | null;
  addDevice(): void;
  stopAdding(): void;
  removeDevice(link: string): Promise<void>;
  /** Asking side. */
  computer: Computer | null;
  busy: 'pair' | 'sync' | null;
  progress: number;
  /** A sync is waiting for the app to be back. */
  paused: boolean;
  receipt: SyncReceipt | null;
  problem: AskProblem | null;
  pairWith(address: string, code: string): Promise<boolean>;
  syncNow(): Promise<void>;
  setAddress(address: string): Promise<boolean>;
  forgetComputer(): Promise<void>;
}

/** "192.168.1.20", with ":port" if it is not the usual one. */
export function parseAddress(input: string): { address: string; port: number } | null {
  const m = /^\s*(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?\s*$/.exec(input);
  if (!m || m[1]!.split('.').some((n) => Number(n) > 255)) return null;
  const port = m[2] ? Number(m[2]) : SYNC_PORT;
  return port > 0 && port < 65536 ? { address: m[1]!, port } : null;
}

export function useLanSync({ repos, life, test, changed }: { repos: Repos; life: AppLife; test: TestLan | undefined; changed: () => void }): LanSync | undefined {
  const [platform] = useState(() => lanPlatform(test));
  const keys = useMemo(() => syncKeys(repos), [repos]);
  const [on, setOnState] = useState(false);
  const [listening, setListening] = useState<LanSync['listening']>(null);
  const [listenFailed, setListenFailed] = useState(false);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [code, setCode] = useState<PairingCode | null>(null);
  const [computer, setComputer] = useState<Computer | null>(null);
  const [busy, setBusy] = useState<LanSync['busy']>(null);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [receipt, setReceipt] = useState<SyncReceipt | null>(null);
  const [problem, setProblem] = useState<AskProblem | null>(null);
  const host = useRef<SyncHost | null>(null);
  const changedRef = useRef(changed);
  changedRef.current = changed;
  const working = useRef(false);

  const loadDevices = useCallback(async () => ((await repos.settings.getRaw(DEVICES_KEY)) as PairedDevice[] | undefined) ?? [], [repos]);

  const start = useCallback(async () => {
    if (!platform?.canAnswer) return;
    try {
      host.current ??= new SyncHost({
        data: repos.sync,
        keys,
        pake: platform.pake,
        name: await platform.deviceName(),
        devices: {
          list: loadDevices,
          async save(device) {
            const all = [...(await loadDevices()).filter((d) => d.link !== device.link), device];
            await repos.settings.setRaw(DEVICES_KEY, all);
            setDevices(all);
          },
        },
        onChange: (what) => {
          if (what === 'paired') setCode(null);
          else changedRef.current();
        },
      });
      const h = host.current;
      setListening(await platform.listen((message) => h.handle(message)));
      setListenFailed(false);
    } catch (e) {
      console.error('Could not listen for other devices', e);
      setListenFailed(true);
    }
  }, [platform, repos, keys, loadDevices]);

  useEffect(() => {
    if (!platform) return;
    void (async () => {
      setDevices(await loadDevices());
      setComputer(((await repos.settings.getRaw(COMPUTER_KEY)) as Computer | undefined) ?? null);
      if (platform.canAnswer && (await repos.settings.getRaw(ON_KEY)) === true) {
        setOnState(true);
        await start();
      }
    })();
  }, [platform, repos, loadDevices, start]);

  // the code is gone from the screen when it no longer works
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setCode(null), Math.max(0, code.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [code]);

  const saveComputer = useCallback(
    async (c: Computer | null) => {
      if (c) await repos.settings.setRaw(COMPUTER_KEY, c);
      else await repos.settings.deleteRaw(COMPUTER_KEY);
      setComputer(c);
    },
    [repos],
  );

  if (!platform) return undefined;

  const transport =
    (at: { address: string; port: number }): Transport =>
    (message) =>
      platform.send(at.address, at.port, message);

  /** One thing at a time; anything that goes wrong becomes a problem the screen can explain. */
  async function run(kind: 'pair' | 'sync', work: () => Promise<void>): Promise<boolean> {
    if (working.current) return false;
    working.current = true;
    setBusy(kind);
    setProblem(null);
    setReceipt(null);
    setProgress(0);
    try {
      await work();
      return true;
    } catch (e) {
      console.error(`Sync: ${kind} failed`, e);
      setProblem(e instanceof Interrupted ? 'interrupted' : e instanceof SyncError ? e.problem : 'broken');
      return false;
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  return {
    canAnswer: platform.canAnswer,
    on,
    listening,
    listenFailed,
    devices,
    code,
    computer,
    busy,
    progress,
    paused,
    receipt,
    problem,
    async setOn(value) {
      setOnState(value);
      await repos.settings.setRaw(ON_KEY, value);
      if (value) return start();
      host.current?.stopAdding();
      setCode(null);
      setListening(null);
      setListenFailed(false);
      await platform.unlisten();
    },
    addDevice: () => setCode(host.current?.addDevice() ?? null),
    stopAdding() {
      host.current?.stopAdding();
      setCode(null);
    },
    async removeDevice(link) {
      const all = (await loadDevices()).filter((d) => d.link !== link);
      await repos.settings.setRaw(DEVICES_KEY, all);
      setDevices(all);
      if (host.current) await host.current.remove(link);
      else await keys.delete(keyName(link));
    },
    async pairWith(input, typed) {
      const at = parseAddress(input);
      if (!at) {
        setProblem('address');
        return false;
      }
      return run('pair', async () => {
        const result = await pair(transport(at), typed, await platform.deviceName(), keys, platform.pake);
        if (computer) await keys.delete(keyName(computer.link));
        await saveComputer({ ...at, link: result.link, name: result.name, lastSynced: null });
      });
    },
    async syncNow() {
      if (!computer) return;
      await run('sync', async () => {
        const release = keepScreenOn();
        try {
          await retriedSync(
            life,
            async () => {
              setProgress(0);
              const result = await syncWith(transport(computer), computer.link, repos.sync, keys, (p) => setProgress(p.done));
              await saveComputer({ ...computer, name: result.name, lastSynced: Date.now() });
              setReceipt(result);
              changedRef.current();
            },
            setPaused,
          );
        } finally {
          release();
        }
      });
    },
    async setAddress(input) {
      const at = parseAddress(input);
      if (!at || !computer) {
        setProblem('address');
        return false;
      }
      setProblem(null);
      await saveComputer({ ...computer, ...at });
      return true;
    },
    async forgetComputer() {
      if (computer) await keys.delete(keyName(computer.link));
      await saveComputer(null);
      setProblem(null);
      setReceipt(null);
    },
  };
}
