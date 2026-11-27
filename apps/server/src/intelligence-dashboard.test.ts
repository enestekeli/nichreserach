import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IntelligenceDashboardSchema } from '@hype/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { readIntelligence } from './intelligence-dashboard.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hype-intelligence-'));
  mkdirSync(join(dir, 'market'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('read-only intelligence reports', () => {
  it('distinguishes missing from invalid reports without exposing paths', async () => {
    writeFileSync(join(dir, 'nis-kumeleri.json'), '{bad');
    const result = await readIntelligence(dir);
    expect(result.clusters.status).toBe('invalid');
    expect(result.manual.status).toBe('missing');
    expect(result.classifications.status).toBe('missing');
    expect(IntelligenceDashboardSchema.parse(result)).toEqual(result);
  });

  it('returns valid empty reports as ready rather than missing', async () => {
    writeFileSync(join(dir, 'siniflama-yerel.json'), '{}');
    writeFileSync(
      join(dir, 'nis-kumeleri.json'),
      JSON.stringify({
        model: 'bge-m3:latest',
        createdAt: '2026-11-27T12:00:00Z',
        threshold: 0.78,
        sampledChannels: 0,
        eligibleChannels: 0,
        clusters: [],
      }),
    );
    const result = await readIntelligence(dir);
    expect(result.classifications).toEqual({
      status: 'ready',
      data: { cachedChannels: 0, categories: [], lastAnalyzedAt: null },
    });
    expect(result.clusters.status).toBe('ready');
  });

  it('refuses a report filed under the wrong evidence mode', async () => {
    writeFileSync(
      join(dir, 'market', 'firsat-raporu.json'),
      JSON.stringify({
        createdAt: '2026-11-27T12:00:00Z',
        version: 'research-priority-v1',
        provisional: true,
        evidenceMode: 'manual plus uncalibrated title decisions',
        rows: [],
      }),
    );
    expect((await readIntelligence(dir)).manual.status).toBe('invalid');
  });

  it('exposes only the fixed report endpoint and does not start a crawl', async () => {
    const { app, ctx } = await createApp({
      dbPath: join(dir, 'test.db'),
      exportsDir: dir,
      logger: false,
    });
    try {
      const result = await app.inject({ method: 'GET', url: '/api/intelligence?path=../test.db' });
      expect(result.statusCode).toBe(200);
      expect(result.headers['cache-control']).toBe('no-store');
      expect(IntelligenceDashboardSchema.parse(result.json()).manual.status).toBe('missing');
      expect(ctx.isBusy).toBe(false);
    } finally {
      await app.close();
    }
  });
});
