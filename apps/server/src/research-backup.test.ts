import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { openTranscriptStore } from '@hype/db';
import { describe, expect, it } from 'vitest';
import {
  createResearchBackup,
  restoreResearchBackup,
  verifyResearchBackup,
} from './research-backup.js';
import { readResearchJson, writeResearchJson } from './research-io.js';

describe('research backup', () => {
  it('backs up a WAL database and restores into an isolated workspace', async () => {
    const root = mkdtempSync(resolve(tmpdir(), 'research-backup-'));
    const directory = resolve(root, 'live');
    const db = resolve(root, 'transcripts.db');
    const store = openTranscriptStore(db);
    try {
      store.enqueue('abcdefghijk', 'en');
      writeResearchJson(resolve(directory, 'cases.json'), []);
      const backup = await createResearchBackup(directory, db, resolve(root, 'backups'));
      expect(verifyResearchBackup(backup).files).toHaveLength(2);
      const destination = resolve(root, 'restored');
      const restored = restoreResearchBackup(backup, destination);
      expect(readResearchJson(resolve(restored.exportsDir, 'monetization', 'cases.json'))).toEqual([]);
      const reopened = openTranscriptStore(restored.transcriptsDb);
      try {
        expect(reopened.status()).toHaveLength(1);
      } finally {
        reopened.close();
      }
      expect(() => restoreResearchBackup(backup, destination)).toThrow();
      writeFileSync(resolve(backup, 'cases.json'), '[1]');
      expect(() => verifyResearchBackup(backup)).toThrow('checksum mismatch');
    } finally {
      store.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
