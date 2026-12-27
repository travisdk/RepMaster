import type { MetaStore } from '../core/auth';
import type { SqlDriver } from './driver';
import { holdsSecrets, moveSecretsOut } from './vault';

/** The name of a backup file: sorts by time, and never clashes with an earlier one made in another minute. */
export function backupFileName(now: Date, tag = ''): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `repmaster-backup-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${tag ? `-${tag}` : ''}.db`;
}

/** The folder and the file name joined with the separator the folder already uses. */
export function backupPath(folder: string, now: Date, tag = ''): string {
  const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
  return `${folder.replace(/[\\/]+$/, '')}${sep}${backupFileName(now, tag)}`;
}

/**
 * Writes a complete, consistent copy of everything the app has saved to `path`. SQLite makes the copy itself, so it is
 * correct even while the app is open and writing. The file must not exist: an older backup is never overwritten.
 *
 * A backup never holds a key or a sign-in: they are kept outside the data. Any still in it (from an earlier version)
 * are moved to `vault` first, and without that no backup is made.
 */
export async function writeBackup(db: SqlDriver, path: string, vault?: MetaStore): Promise<void> {
  if (vault) await moveSecretsOut(db, vault);
  if (await holdsSecrets(db)) throw new Error('The data still holds sign-ins; no backup was made.');
  // The copy is marked, so that the app that opens it (after a restore, here or on another device) takes a new device id
  // for synchronisation. The mark is in the live data only while the copy is made; should the app stop just then, this
  // device takes a new id at its next start, which only means that its next sync is a full one.
  await db.execute(`INSERT OR REPLACE INTO meta (key, value) VALUES ('new_identity', '1')`);
  try {
    await db.execute('VACUUM INTO ?', [path]);
  } finally {
    await db.execute(`DELETE FROM meta WHERE key = 'new_identity'`);
  }
}

/** A backup found in the Documents folder, as the desktop side lists it. */
export interface BackupInfo {
  name: string;
  size: number;
  /** Seconds since 1970. */
  modified: number;
}

/** "12.3 MB", "850 KB": the size of a backup for people. */
export function backupSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
