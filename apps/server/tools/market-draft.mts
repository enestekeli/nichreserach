import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  LOCAL_MODELS,
  LocalOllama,
  MARKET_PROMPT_VERSION,
  MarketDraftSchema,
  MarketEvidenceSchema,
} from '../src/local-intelligence.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(root, 'exports', 'market');
const path = resolve(out, 'nis-onerileri.json');
const model = z.enum(LOCAL_MODELS).parse(process.env.HYPE_LOCAL_MODEL ?? 'qwen3:8b');
const limit = z.coerce
  .number()
  .int()
  .min(1)
  .max(10)
  .parse(process.argv[2] ?? '3');
const EvidenceFileSchema = z.array(
  z.object({
    id: z.string(),
    channels: z.array(
      z.object({
        id: z.string(),
        name: z.string().nullable().optional(),
        language: z.string().optional(),
        sampleTitles: z.array(z.string()).optional(),
      }),
    ),
  }),
);
const CacheSchema = z.record(
  z.string(),
  z.object({
    fingerprint: z.string(),
    model: z.string(),
    modelDigest: z.string(),
    promptVersion: z.string(),
    draftedAt: z.string(),
    draft: MarketDraftSchema,
  }),
);
const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const clusters = EvidenceFileSchema.parse(read(resolve(out, 'nis-kanitlari.json')));
const cache = CacheSchema.parse(existsSync(path) ? read(path) : {});
const ollama = new LocalOllama();
const digest = await ollama.digest(model);
let completed = 0;
let skipped = 0;
let failed = 0;

for (const cluster of clusters) {
  if (completed + failed >= limit) break;
  const evidence = MarketEvidenceSchema.safeParse(
    [...new Map(cluster.channels.map((channel) => [channel.id, channel])).values()]
      .map((channel) => ({
        id: channel.id,
        name: channel.name?.slice(0, 200) ?? null,
        language: channel.language ?? 'unknown',
        titles: (channel.sampleTitles ?? [])
          .map((title) => title.trim().slice(0, 160))
          .filter(Boolean)
          .slice(0, 3),
      }))
      .filter((channel) => channel.titles.length > 0)
      .slice(0, 6),
  );
  if (!evidence.success) {
    skipped += 1;
    continue;
  }
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([MARKET_PROMPT_VERSION, digest, evidence.data]))
    .digest('hex');
  if (cache[cluster.id]?.fingerprint === fingerprint) {
    skipped += 1;
    continue;
  }
  try {
    const draft = await ollama.draftMarketQueries(model, evidence.data);
    cache[cluster.id] = {
      fingerprint,
      model,
      modelDigest: digest,
      promptVersion: MARKET_PROMPT_VERSION,
      draftedAt: new Date().toISOString(),
      draft,
    };
    writeFileSync(`${path}.tmp`, JSON.stringify(cache, null, 2), 'utf8');
    renameSync(`${path}.tmp`, path);
    completed += 1;
    console.log(`${cluster.id}: ${draft.ad}`);
  } catch (error) {
    failed += 1;
    console.error(`${cluster.id}: ${String(error)}`);
    if (failed >= 3) break;
  }
}
console.log(`Market drafts: ${completed} completed, ${skipped} skipped, ${failed} failed`);
console.log('Review nis-onerileri.json before editing nisler.json.');
if (failed > 0) process.exitCode = 1;
