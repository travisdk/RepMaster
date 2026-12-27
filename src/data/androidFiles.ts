import { backupPath, writeBackup } from './backup';
import type { MetaStore } from '../core/auth';
import type { SqlDriver } from './driver';

/**
 * Files on Android go through the system's own dialogs: the user says where a file is saved and which one is read. The
 * dialogs give an address (content://…) that the file plugin can read and write.
 */
export async function saveFileAs(name: string, bytes: Uint8Array): Promise<boolean> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  const { writeFile } = await import('@tauri-apps/plugin-fs');
  const target = await save({ defaultPath: name });
  if (!target) return false;
  await writeFile(target, bytes);
  return true;
}

/** Makes a backup and saves it where the user chooses. False: the user closed the dialog. */
export async function backupToChosenPlace(db: SqlDriver, folder: string, vault: MetaStore): Promise<boolean> {
  const { readFile } = await import('@tauri-apps/plugin-fs');
  // the copy is made in the app's own folder first, as SQLite can only write to a path
  const path = backupPath(folder, new Date());
  await writeBackup(db, path, vault);
  try {
    return await saveFileAs(path.slice(path.lastIndexOf('/') + 1), await readFile(path));
  } finally {
    await removeCopy(path);
  }
}

/** Removes a copy in the app's own folder that has served its purpose. A copy left behind does no harm. */
export async function removeCopy(path: string): Promise<void> {
  const { remove } = await import('@tauri-apps/plugin-fs');
  await remove(path).catch((e) => console.warn('Could not remove a copy of a backup', e));
}

/** Lets the user choose a backup and copies it to the app's own folder; the copy's name, or undefined if none was chosen. */
export async function pickBackup(folder: string): Promise<string | undefined> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const { readFile, writeFile } = await import('@tauri-apps/plugin-fs');
  const source = await open({ multiple: false, directory: false });
  if (!source) return undefined;
  const path = backupPath(folder, new Date(), 'picked');
  await writeFile(path, await readFile(source));
  return path.slice(path.lastIndexOf('/') + 1);
}
