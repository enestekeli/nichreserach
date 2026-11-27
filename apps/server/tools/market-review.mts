import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { LOCAL_MODELS, LocalOllama } from '../src/local-intelligence.js';
import { PlanSchema, ReviewSchema, SupplySchema, summarizeMarkets } from '../src/market-gap.js';
import {
  type Candidate,
  candidateFingerprint,
  collectCandidates,
  combineReviews,
  ReviewCacheSchema,
  reviewKey,
} from '../src/market-review.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(root, 'exports', 'market');
const read = (path: string): unknown => JSON.parse(readFileSync(resolve(out, path), 'utf8'));
const save = (path: string, value: unknown) => {
  const dest = resolve(out, path);
  writeFileSync(`${dest}.tmp`, JSON.stringify(value, null, 2), 'utf8');
  renameSync(`${dest}.tmp`, dest);
};
const model = z.enum(LOCAL_MODELS).parse(process.env.HYPE_LOCAL_MODEL ?? 'qwen3:8b');
const limit = z.coerce
  .number()
  .int()
  .min(1)
  .max(500)
  .parse(process.argv[2] ?? '40');
const plan = PlanSchema.parse(read('nisler.json'));
const samples = z.array(SupplySchema).parse(read('arz-ham.json'));
const manual = ReviewSchema.parse(
  existsSync(resolve(out, 'review.json')) ? read('review.json') : [],
);
const cache = ReviewCacheSchema.parse(
  existsSync(resolve(out, 'review-yerel.json')) ? read('review-yerel.json') : {},
);
const candidates = collectCandidates(plan, samples);
const manualKeys = new Set(manual.map(reviewKey));
const ollama = new LocalOllama();
const digest = await ollama.digest(model);
const groups = new Map<string, Candidate[]>();
const pending = candidates
  .filter((item) => !manualKeys.has(reviewKey(item)) && !cache[candidateFingerprint(item, digest)])
  .slice(0, limit);
for (const item of pending) {
  const key = JSON.stringify([item.nis, item.dil, item.niche, item.query]);
  const group = groups.get(key) ?? [];
  group.push(item);
  groups.set(key, group);
}

let completed = 0;
let failed = 0;
outer: for (const group of groups.values()) {
  for (let start = 0; start < group.length; start += 8) {
    const batch = group.slice(start, start + 8);
    const first = batch[0];
    if (!first) continue;
    try {
      const decisions = await ollama.reviewMarketTitles(model, {
        niche: first.niche,
        language: first.dil,
        query: first.query,
        titles: batch.map((item) => item.title),
      });
      for (const result of decisions) {
        const item = batch[result.index];
        if (!item) throw new Error('Missing batch item');
        cache[candidateFingerprint(item, digest)] = {
          decision: {
            verdict: result.verdict,
            confidence: result.confidence,
            reason: result.reason,
          },
          model,
          modelDigest: digest,
          reviewedAt: new Date().toISOString(),
        };
      }
      save('review-yerel.json', cache);
      completed += batch.length;
      console.log(`Reviewed: ${completed}/${pending.length}`);
    } catch (error) {
      failed += 1;
      console.error(String(error));
      if (failed >= 3) break outer;
    }
  }
}
const combined = combineReviews(manual, candidates, cache, digest);
save(
  'review-onerileri.json',
  candidates.map((item) => ({
    ...item,
    manual: manualKeys.has(reviewKey(item)),
    suggestion: cache[candidateFingerprint(item, digest)] ?? null,
  })),
);
save('pazar-raporu-yerel.json', {
  createdAt: new Date().toISOString(),
  provisional: true,
  evidence: 'manual plus uncalibrated high-confidence title-based AI decisions',
  model,
  modelDigest: digest,
  automaticReviews: combined.automatic,
  report: summarizeMarkets(plan, samples, combined.reviews),
});
console.log(`Market review: ${completed} new decisions; ${failed} failed batches`);
if (failed > 0) process.exitCode = 1;
