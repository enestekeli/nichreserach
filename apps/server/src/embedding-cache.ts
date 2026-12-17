import { ResearchCache, researchCacheKey } from './research-cache.js';
import { unitVector } from './script-semantic.js';

export function createEmbeddingCache(path: string) {
  return new ResearchCache<number[]>(path, 500, unitVector);
}

export async function cachedEmbeddings(
  texts: string[],
  identity: string,
  cache: ReturnType<typeof createEmbeddingCache>,
  provider: (texts: string[]) => Promise<unknown>,
) {
  const keys = texts.map((text) => researchCacheKey(identity, text));
  const found = new Map<string, number[]>();
  const missing = new Map<string, string>();
  for (const [index, key] of keys.entries()) {
    if (found.has(key) || missing.has(key)) continue;
    const value = cache.get(key);
    if (value) found.set(key, value);
    else missing.set(key, texts[index] ?? '');
  }
  if (missing.size) {
    const raw = await provider([...missing.values()]);
    if (!Array.isArray(raw) || raw.length !== missing.size) {
      throw new Error('Embedding count mismatch');
    }
    const vectors = raw.map(unitVector);
    for (const [index, key] of [...missing.keys()].entries()) {
      const vector = vectors[index];
      if (!vector) throw new Error('Missing embedding vector');
      found.set(key, vector);
    }
  }
  const result = keys.map((key) => {
    const vector = found.get(key);
    if (!vector) throw new Error('Missing cached embedding');
    return vector;
  });
  if (new Set(result.map((vector) => vector.length)).size > 1) {
    throw new Error('Embedding dimensions differ');
  }
  for (const key of missing.keys()) cache.set(key, found.get(key));
  return result;
}
