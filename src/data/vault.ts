/**
 * Where secrets are kept when there is no keychain, and getting them out of the data: nothing secret may be in the
 * data file, because a backup is a copy of it.
 */
import type { MetaStore } from '../core/auth';
import { keyName } from '../core/sync/protocol';
import type { SqlDriver } from './driver';
import { isTauri } from './drivers';
import type { Repos } from './repositories';

/** Keys of secrets start with this (see FallbackSecretStore). */
const PREFIX = 'secret:';
/** A token saved as plain text by early versions, and what it is called now. */
const LEGACY_TOKEN = 'lichessToken';
const TOKEN = `${PREFIX}lichess-token`;
const RESTORED = 'restored';

const invoke = async <T>(cmd: string, args: Record<string, unknown>) => (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);

const fileVault: MetaStore = {
  get: async (key) => (await invoke<string | null>('vault_get', { key })) ?? undefined,
  set: (key, value) => invoke<void>('vault_set', { key, value: String(value) }),
  delete: (key) => invoke<void>('vault_delete', { key }),
};

/** The secrets' own file in the apps; in the browser version, which has no backups, the settings. */
export function secretVault(repos: Repos): MetaStore {
  if (isTauri()) return fileVault;
  return {
    get: (k) => repos.settings.getRaw(k),
    set: (k, v) => repos.settings.setRaw(k, v),
    delete: (k) => repos.settings.deleteRaw(k),
  };
}

const secretRows = (db: SqlDriver) =>
  db.select<{ key: string; value: string }>(`SELECT key, value FROM settings WHERE key LIKE '${PREFIX}%' OR key = '${LEGACY_TOKEN}'`);

/** Whether the data still holds anything secret. */
export const holdsSecrets = async (db: SqlDriver): Promise<boolean> => (await secretRows(db)).length > 0;

/** Move secrets that are in the data (from earlier versions) to the vault. Each is removed only once it is saved. */
export async function moveSecretsOut(db: SqlDriver, vault: MetaStore): Promise<void> {
  for (const row of await secretRows(db)) {
    const value: unknown = JSON.parse(row.value);
    const name = row.key === LEGACY_TOKEN ? TOKEN : row.key;
    if (typeof value === 'string' && value.trim() && (await vault.get(name)) === undefined) {
      await vault.set(name, value.trim());
      if (row.key === LEGACY_TOKEN) await db.execute(`INSERT OR REPLACE INTO settings (key, value) VALUES ('lichessTokenSource', '"manual"')`);
    }
    await db.execute(`DELETE FROM settings WHERE key = ?`, [row.key]);
  }
}

/** The pairs the data knows of, on either side. */
async function links(db: SqlDriver): Promise<string[]> {
  const rows = await db.select<{ value: string }>(`SELECT value FROM settings WHERE key IN ('syncDevices', 'syncComputer')`);
  return rows.flatMap((r) => [JSON.parse(r.value) as { link: string } | { link: string }[]].flat().map((p) => p.link));
}

/**
 * A restore has been chosen: noted outside the data, which is about to be replaced, with the pairs this device has
 * now, so that their keys can be forgotten too.
 */
export const noteRestore = async (db: SqlDriver, vault: MetaStore): Promise<void> => vault.set(RESTORED, JSON.stringify(await links(db)));

/**
 * At start, after a restore: whatever signs this device in or pairs it is forgotten, both what the device had and what
 * the restored data brought, so the user does both again. True when there was a restore, for the receipt.
 */
export async function finishRestore(db: SqlDriver, vault: MetaStore, secrets: { delete(name: string): Promise<void> }): Promise<boolean> {
  const noted = await vault.get(RESTORED);
  if (typeof noted !== 'string') return false;
  const pairs = new Set([...(JSON.parse(noted) as string[]), ...(await links(db))]);
  for (const name of ['lichess-token', ...[...pairs].map(keyName)]) await secrets.delete(name);
  await db.execute(`DELETE FROM settings WHERE key LIKE '${PREFIX}%' OR key IN ('${LEGACY_TOKEN}', 'lichessUsername', 'lichessTokenSource', 'syncListen', 'syncDevices', 'syncComputer')`);
  await vault.delete(RESTORED);
  return true;
}
