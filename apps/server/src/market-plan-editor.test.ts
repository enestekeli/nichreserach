import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { MarketPlanConflict, readMarketPlan, saveMarketPlan } from './market-plan-editor.js';

let dir: string;
const queries = { en: ['history documentary'], es: [], pt: [], de: [], tr: [] };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hype-plan-'));
  mkdirSync(join(dir, 'market'));
  writeFileSync(
    join(dir, 'market', 'nisler.json'),
    JSON.stringify([
      { anahtar: 'a', ad: 'old', sorgular: { en: [], fr: ['histoire'] } },
      { anahtar: 'b', ad: 'other', sorgular: { en: ['other topic'] } },
    ]),
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('market plan editing', () => {
  it('saves only the selected niche and preserves other languages', () => {
    const original = readMarketPlan(dir);
    const updated = saveMarketPlan(dir, {
      revision: original.revision,
      niche: 'a',
      name: 'History',
      queries,
    });
    expect(updated.revision).not.toBe(original.revision);
    expect(updated.entries[0]?.queries.fr).toEqual(['histoire']);
    expect(updated.entries[0]?.queries.en).toEqual(queries.en);
    expect(updated.entries[1]).toEqual(original.entries[1]);
  });

  it('rejects stale revisions and malformed text without overwriting the plan', () => {
    const original = readMarketPlan(dir);
    const edit = { revision: original.revision, niche: 'a', name: 'History', queries };
    saveMarketPlan(dir, edit);
    const saved = readFileSync(join(dir, 'market', 'nisler.json'), 'utf8');
    expect(() => saveMarketPlan(dir, edit)).toThrow(MarketPlanConflict);
    expect(() =>
      saveMarketPlan(dir, {
        ...edit,
        revision: readMarketPlan(dir).revision,
        queries: { ...queries, es: ['cÃ¡maras'] },
      }),
    ).toThrow(MarketPlanConflict);
    expect(readFileSync(join(dir, 'market', 'nisler.json'), 'utf8')).toBe(saved);
  });

  it('requires explicit local mutation header', async () => {
    const { app } = await createApp({
      dbPath: join(dir, 'test.db'),
      exportsDir: dir,
      logger: false,
    });
    try {
      const payload = {
        revision: readMarketPlan(dir).revision,
        niche: 'a',
        name: 'History',
        queries,
      };
      const url = '/api/intelligence/market-plan';
      expect((await app.inject({ method: 'PUT', url, payload })).statusCode).toBe(403);
      const result = await app.inject({
        method: 'PUT',
        url,
        payload,
        headers: { 'x-hype-local-job': '1' },
      });
      expect(result.statusCode).toBe(200);
      expect(readMarketPlan(dir).entries[0]?.name).toBe('History');
    } finally {
      await app.close();
    }
  });
});
