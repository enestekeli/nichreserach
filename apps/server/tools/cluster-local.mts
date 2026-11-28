import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { InputSchema, LocalOllama, normalizeInput } from '../src/local-intelligence.js';
import { assessChannelNetwork } from '../src/network-evidence.js';
import {
  type ChannelVector,
  clusterChannels,
  DEFAULT_SIMILARITY,
  EMBEDDING_MODEL,
  EMBEDDING_VERSION,
  embeddingKey,
  unitVector,
} from '../src/niche-clusters.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(root, 'exports');
const cachePath = resolve(out, 'nis-vektorleri.json');
const outputPath = resolve(out, 'nis-kumeleri.json');
const limit = z.coerce
  .number()
  .int()
  .min(1)
  .max(2500)
  .parse(process.argv[2] ?? '1000');
const threshold = z.coerce
  .number()
  .gt(0)
  .max(1)
  .parse(process.argv[3] ?? DEFAULT_SIMILARITY);
const input = z
  .array(InputSchema)
  .parse(JSON.parse(readFileSync(resolve(out, 'nis-girdi.json'), 'utf8')));
const items = [...new Map(input.map((item) => [item.id, normalizeInput(item)])).values()]
  .filter((item) => item.basliklar.length > 0)
  .slice(0, limit);
const VectorSchema = z.array(z.number().finite()).length(1024);
const VectorCacheSchema = z.record(z.string(), z.object({ key: z.string(), vector: VectorSchema }));
const cache = (() => {
  try {
    return VectorCacheSchema.parse(JSON.parse(readFileSync(cachePath, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return VectorCacheSchema.parse({});
    throw error;
  }
})();

function save(path: string, data: unknown): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(data), 'utf8');
  renameSync(`${path}.tmp`, path);
}

mkdirSync(out, { recursive: true });
const ollama = new LocalOllama();
const digest = await ollama.digest(EMBEDDING_MODEL);
const pending = items.map((item) => {
  const text = item.basliklar.join('\n');
  return { item, text, key: embeddingKey(text, digest) };
});
const missing = pending.filter(({ item, key }) => cache[item.id]?.key !== key);
for (let start = 0; start < missing.length; start += 8) {
  const batch = missing.slice(start, start + 8);
  const vectors = await ollama.embed(batch.map((entry) => entry.text));
  for (const [index, entry] of batch.entries()) {
    const vector = VectorSchema.parse(vectors[index]);
    unitVector(vector);
    cache[entry.item.id] = { key: entry.key, vector };
  }
  save(cachePath, cache);
  console.log(`New vectors: ${Math.min(start + batch.length, missing.length)}/${missing.length}`);
}

const points: ChannelVector[] = pending.map(({ item, key }) => {
  const entry = cache[item.id];
  if (!entry || entry.key !== key) throw new Error('Missing embedding');
  return { id: item.id, language: item.dil, vector: entry.vector };
});
const clusters = clusterChannels(points, threshold).sort(
  (a, b) => b.members.length - a.members.length || a.id.localeCompare(b.id),
);
const byId = new Map(items.map((item) => [item.id, item]));
save(outputPath, {
  model: EMBEDDING_MODEL,
  modelDigest: digest,
  version: EMBEDDING_VERSION,
  threshold,
  createdAt: new Date().toISOString(),
  sampledChannels: points.length,
  eligibleChannels: input.length,
  clusters: clusters.map((cluster) => ({
    ...cluster,
    networkEvidence: assessChannelNetwork(
      cluster.members.flatMap((id) => {
        const item = byId.get(id);
        return item ? [{ id, name: item.ad, titles: item.basliklar }] : [];
      }),
    ),
    channels: cluster.members.map((id) => {
      const item = byId.get(id);
      return { id, name: item?.ad, language: item?.dil, sampleTitles: item?.basliklar.slice(0, 3) };
    }),
  })),
});
console.log(`${points.length} channels, ${clusters.length} groups, ${missing.length} new vectors`);
console.log(outputPath);
