import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { acquireRadarOwner } from './client.js';

describe('radar lifetime ownership', () => {
  it('refuses another owner and permits reopening after release', () => {
    const dir = mkdtempSync(join(tmpdir(), 'radar-owner-'));
    const path = join(dir, 'radar.db');
    const release = acquireRadarOwner(path);
    try {
      expect(() => acquireRadarOwner(join(dir, '.', 'radar.db'))).toThrow(/server owner/);
      release();
      const next = acquireRadarOwner(path);
      next();
    } finally {
      release();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
