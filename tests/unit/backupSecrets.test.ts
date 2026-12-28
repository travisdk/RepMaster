import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { MetaStore } from '../../src/core/auth';
import { keyName } from '../../src/core/sync/protocol';
import { writeBackup } from '../../src/data/backup';
import { Repos } from '../../src/data/repositories';
import { FallbackSecretStore } from '../../src/data/secrets';
import { finishRestore, moveSecretsOut, noteRestore } from '../../src/data/vault';
import { closeFileDbs, memoryDb } from './nodeDriver';

const dir = mkdtempSync(join(tmpdir(), 'repmaster-secrets-'));
afterAll(() => {
  closeFileDbs();
  rmSync(dir, { recursive: true, force: true });
});

const TOKEN = 'lio_VERYSECRETTOKEN';
const OLD_TOKEN = 'lip_OLDPLAINTEXTTOKEN';
const SYNC_KEY = 'c0ffee'.repeat(10) + 'cafe';
const LINK = 'a'.repeat(32);
const SECRETS = [TOKEN, OLD_TOKEN, SYNC_KEY];

function memoryVault(): MetaStore & { all: Map<string, unknown> } {
  const all = new Map<string, unknown>();
  return { all, get: async (k) => all.get(k), set: async (k, v) => void all.set(k, v), delete: async (k) => void all.delete(k) };
}

/** Data as an earlier version left it: the secrets lie in the settings. */
async function dataWithSecrets(name: string) {
  const db = await memoryDb(join(dir, `${name}.db`));
  const repos = new Repos(db);
  const inData = new FallbackSecretStore(undefined, {
    get: (k) => repos.settings.getRaw(k),
    set: (k, v) => repos.settings.setRaw(k, v),
    delete: (k) => repos.settings.deleteRaw(k),
  });
  await inData.set('lichess-token', TOKEN);
  await inData.set(keyName(LINK), SYNC_KEY);
  await repos.settings.setRaw('lichessToken', OLD_TOKEN);
  await repos.settings.setRaw('syncComputer', { link: LINK, name: 'Desk', address: '192.168.1.2', port: 1, lastSynced: null });
  return { db, repos };
}

/** Every byte of the file, free pages included. */
const holds = (path: string) => SECRETS.filter((s) => readFileSync(path).includes(s));

describe('backups and secrets', () => {
  it('a backup holds no key and no token, and they are kept in the vault', async () => {
    const { db } = await dataWithSecrets('one');
    const vault = memoryVault();
    const path = join(dir, 'backup.db');
    await writeBackup(db, path, vault);
    expect(holds(path)).toEqual([]);
    expect(vault.all.get('secret:lichess-token')).toBe(TOKEN);
    expect(vault.all.get(`secret:${keyName(LINK)}`)).toBe(SYNC_KEY);
  });

  it('makes no backup at all when the secrets cannot be moved out', async () => {
    const { db } = await dataWithSecrets('two');
    const path = join(dir, 'never.db');
    await expect(writeBackup(db, path)).rejects.toThrow();
    const broken: MetaStore = { get: async () => undefined, set: async () => Promise.reject(new Error('full')), delete: async () => undefined };
    await expect(writeBackup(db, path, broken)).rejects.toThrow();
    expect(() => readFileSync(path)).toThrow();
  });

  it('after a restore nothing signs in or pairs the device, from before or from the restored data', async () => {
    // restoring a backup from an earlier version, which still has secrets in it
    const { db, repos } = await dataWithSecrets('three');
    const vault = memoryVault();
    const secrets = new FallbackSecretStore(undefined, vault);
    const before = 'b'.repeat(32);
    await secrets.set(keyName(before), SYNC_KEY);
    await secrets.set('lichess-token', TOKEN);
    expect(await finishRestore(db, vault, secrets)).toBe(false);

    await noteRestore(db, vault);
    await vault.set('restored', JSON.stringify([before]));
    expect(await finishRestore(db, vault, secrets)).toBe(true);
    await moveSecretsOut(db, vault);
    expect([...vault.all.keys()]).toEqual([]);
    expect(await repos.settings.getRaw('syncComputer')).toBeUndefined();
    expect(await repos.settings.getRaw('secret:lichess-token')).toBeUndefined();
    expect(await finishRestore(db, vault, secrets)).toBe(false);
  });
});
