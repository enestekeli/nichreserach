import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { schema } from './schema.js';

export type Db = ReturnType<typeof drizzle<typeof schema>>;

export interface DbHandle {
  db: Db;
  raw: Database.Database;
  close(): void;
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/**
 * Veritabanını açar, pragmaları kurar ve migration'ları uygular.
 *
 * Ayrı SQLite kilidi migration çağrılarını süreçler arasında sıraya alır.
 * Drizzle kendi transaction'ını yönetir. WAL, eşzamanlı
 * okumalara izin verir, ancak yazıcı çakışmalarını ortadan kaldırmaz.
 */
export function openDatabase(path: string): DbHandle {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });

  const raw = new Database(path);
  raw.pragma('busy_timeout = 5000');
  raw.pragma('journal_mode = WAL');
  raw.pragma('synchronous = NORMAL');
  raw.pragma('foreign_keys = ON');
  raw.pragma('journal_size_limit = 67108864');

  const db = drizzle(raw, { schema });
  try {
    if (path === ':memory:') {
      migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    } else {
      // Drizzle issues BEGIN itself; use a separate SQLite database for the mutex.
      // The OS releases its lock when the process exits, even on a crash.
      const mutex = new Database(`${realpathSync(path)}.migration-lock.db`);
      try {
        mutex.pragma('busy_timeout = 30000');
        mutex.transaction(() => migrate(db, { migrationsFolder: MIGRATIONS_DIR })).immediate();
      } finally {
        mutex.close();
      }
    }
  } catch (error) {
    raw.close();
    throw error;
  }

  return {
    db,
    raw,
    close() {
      // Uzun taramalardan sonra WAL dosyası büyür; kapanışta ana dosyaya katlanır.
      try {
        raw.pragma('wal_checkpoint(TRUNCATE)');
      } finally {
        raw.close();
      }
    },
  };
}

/** Existing SQLite data only: no migrations, maintenance or WAL checkpoint. */
export function openReadOnlyDatabase(path: string): DbHandle {
  const raw = new Database(path, { readonly: true, fileMustExist: true });
  raw.pragma('busy_timeout = 5000');
  return { db: drizzle(raw, { schema }), raw, close: () => raw.close() };
}

/** Maintenance connection: never create a database, migrate, or truncate the WAL on close. */
export function openExistingDatabase(path: string): DbHandle {
  const raw = new Database(path, { fileMustExist: true });
  raw.pragma('busy_timeout = 5000');
  raw.pragma('foreign_keys = ON');
  return { db: drizzle(raw, { schema }), raw, close: () => raw.close() };
}

/** Local server lifetime lock, independent of the main SQLite writer transaction. */
export function acquireRadarOwner(path: string): () => void {
  if (path === ':memory:') return () => undefined;
  const absolute = resolve(path);
  mkdirSync(dirname(absolute), { recursive: true });
  const canonical = existsSync(absolute)
    ? realpathSync(absolute)
    : join(realpathSync(dirname(absolute)), basename(absolute));
  const lock = new Database(`${canonical}.server-lock.db`, { timeout: 0 });
  try {
    lock.exec('BEGIN IMMEDIATE');
  } catch (error) {
    lock.close();
    throw new Error('Radar database already has a server owner', { cause: error });
  }
  return () => {
    if (!lock.open) return;
    try {
      lock.exec('ROLLBACK');
    } finally {
      lock.close();
    }
  };
}
