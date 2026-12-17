import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ResearchCache, researchCacheKey } from './research-cache.js';

const dirs: string[] = [];
function file() {
  const dir = mkdtempSync(join(tmpdir(), 'hype-cache-'));
  dirs.push(dir);
  return join(dir, 'cache.json');
}
const validate = (value: unknown) => (typeof value === 'string' ? value : null);

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('research cache', () => {
  it('persists valid values and separates content and algorithm versions', () => {
    const path = file();
    const cache = new ResearchCache(path, 10, validate);
    const key = researchCacheKey('v1', 'content');
    cache.set(key, 'result');
    cache.flush();
    const restored = new ResearchCache(path, 10, validate);
    expect(restored.get(key)).toBe('result');
    expect(restored.get(researchCacheKey('v2', 'content'))).toBeUndefined();
    expect(restored.get(researchCacheKey('v1', 'changed'))).toBeUndefined();
    expect(restored.stats().hits).toBe(1);
  });

  it('evicts the least recently accessed entry', () => {
    const cache = new ResearchCache(file(), 2, validate);
    const a = researchCacheKey('v1', 'a');
    const b = researchCacheKey('v1', 'b');
    const c = researchCacheKey('v1', 'c');
    cache.set(a, 'A');
    cache.set(b, 'B');
    expect(cache.get(a)).toBe('A');
    cache.set(c, 'C');
    expect(cache.get(b)).toBeUndefined();
    expect(cache.get(a)).toBe('A');
    expect(cache.stats().evicted).toBe(1);
  });

  it('ignores malformed cache files and invalid values', () => {
    const path = file();
    writeFileSync(path, 'not JSON');
    const cache = new ResearchCache(path, 10, validate);
    expect(cache.stats().readError).toBe(true);
    const key = researchCacheKey('v1', 'content');
    expect(cache.get(key)).toBeUndefined();
    expect(() => cache.set(key, 42)).toThrow();
    cache.set(key, 'recomputed');
    cache.flush();
    expect(new ResearchCache(path, 10, validate).get(key)).toBe('recomputed');
  });
});
