import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from '../../src/data/driver';
import { migrate } from '../../src/data/schema';

const files = new Set<DatabaseSync>();

/** Close the databases in files: Windows cannot delete a folder while one of them is open. */
export function closeFileDbs(): void {
  for (const db of files) db.close();
  files.clear();
}

export async function memoryDb(path = ':memory:'): Promise<SqlDriver> {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') {
    // a test's file need not survive a power cut, and waiting for the disk after every statement takes seconds on Windows
    db.exec('PRAGMA synchronous = OFF');
    files.add(db);
  }
  const driver: SqlDriver = {
    async execute(sql, params: SqlValue[] = []) {
      const r = db.prepare(sql).run(...params);
      return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
    },
    async select<T>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
  };
  await migrate(driver);
  return driver;
}
