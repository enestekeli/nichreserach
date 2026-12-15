import { z } from 'zod';
import { ResearchCache, researchCacheKey } from './research-cache.js';
import { unitVector } from './script-semantic.js';

const model = 'bge-m3';
const endpoint = 'http://127.0.0.1:11434';
const tagsSchema = z.object({
  models: z.array(z.object({ name: z.string(), digest: z.string() })),
});
const versionSchema = z.object({ version: z.string().min(1).max(100) });

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(endpoint + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Ollama HTTP ${response.status}`);
  return response.json();
}

export async function localModelIdentity() {
  const tags = tagsSchema.parse(await getJson('/api/tags'));
  const tag = tags.models.find((row) => row.name === model || row.name === `${model}:latest`);
  if (!tag || !/^(?:sha256:)?[a-f0-9]{64}$/.test(tag.digest)) {
    throw new Error('Local BGE-M3 model digest unavailable');
  }
  const version = versionSchema.parse(await getJson('/api/version'));
  return JSON.stringify([model, tag.digest, version.version, 'embed-no-truncate-v1']);
}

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
