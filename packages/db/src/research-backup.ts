import Database from 'better-sqlite3';

export async function backupResearchDatabase(source: string, destination: string) {
  const db = new Database(source, { readonly: true, fileMustExist: true });
  try {
    await db.backup(destination);
  } finally {
    db.close();
  }
  verifyResearchDatabase(destination);
}

export function verifyResearchDatabase(path: string) {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    if (db.pragma('quick_check', { simple: true }) !== 'ok') {
      throw new Error('Research database integrity check failed');
    }
  } finally {
    db.close();
  }
}
