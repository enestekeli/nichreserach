import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CRAWL_CONFIG } from '@hype/shared';
import { describe, expect, it } from 'vitest';
import { createStorage } from './index.js';

describe('maintenance storage', () => {
  it('opens existing data without interrupting live runs or migrating on dry runs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hype-maintenance-'));
    const path = join(dir, 'radar.db');
    const server = createStorage({ path, appVersion: 'test' });
    try {
      server.runs.create('live', DEFAULT_CRAWL_CONFIG, null);
      for (const mode of ['maintenance', 'readonly'] as const) {
        const tool = createStorage({ path, appVersion: 'test-tool', mode });
        try {
          expect(tool.runs.get('live')?.status).toBe('crawling');
          expect(server.runs.findResumable()).toBeNull();
          if (mode === 'readonly') {
            expect(() => tool.runs.setStatus('live', 'interrupted')).toThrow();
          }
        } finally {
          tool.close();
        }
      }
      expect(server.runs.get('live')?.status).toBe('crawling');
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
