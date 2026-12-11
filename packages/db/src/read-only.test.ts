import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase, openReadOnlyDatabase } from './client.js';

it('reads live WAL data but cannot modify the database or create a missing file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hype-readonly-'));
  const path = join(dir, 'live.db');
  const writer = openDatabase(path);
  try {
    writer.raw
      .prepare('insert into app_state (key, value, updated_at) values (?, ?, ?)')
      .run('test', 'original', 1);
    const reader = openReadOnlyDatabase(path);
    try {
      expect(reader.raw.prepare('select value from app_state where key = ?').get('test')).toEqual({
        value: 'original',
      });
      expect(() => reader.raw.prepare('delete from app_state').run()).toThrow();
    } finally {
      reader.close();
    }
    expect(writer.raw.prepare('select value from app_state where key = ?').get('test')).toEqual({
      value: 'original',
    });
    expect(() => openReadOnlyDatabase(join(dir, 'missing.db'))).toThrow();
  } finally {
    writer.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
