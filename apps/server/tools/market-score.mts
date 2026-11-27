import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { LOCAL_MODELS, LocalOllama } from '../src/local-intelligence.js';
import { PlanSchema, ReviewSchema, SupplySchema } from '../src/market-gap.js';
import {
  LeaderReviewSchema,
  LeaderSamplesSchema,
  summarizeLeaders,
} from '../src/market-leaders.js';
import {
  collectCandidates,
  combineReviews,
  ReviewCacheSchema,
} from '../src/market-review.js';
import { scoreMarkets } from '../src/market-score.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(root, 'exports', 'market');
const read = (name: string): unknown => JSON.parse(readFileSync(resolve(out, name), 'utf8'));
const optional = (name: string, fallback: unknown): unknown =>
  existsSync(resolve(out, name)) ? read(name) : fallback;
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--local')) {
  throw new Error('Usage: pnpm market:score [--local]');
}
const local = args[0] === '--local';
const plan = PlanSchema.parse(read('nisler.json'));
const samples = z.array(SupplySchema).parse(read('arz-ham.json'));
const manual = ReviewSchema.parse(optional('review.json', []));
let reviews = manual;
let automaticReviews = 0;
let modelDigest: string | null = null;
if (local) {
  const model = z.enum(LOCAL_MODELS).parse(process.env.HYPE_LOCAL_MODEL ?? 'qwen3:8b');
  modelDigest = await new LocalOllama().digest(model);
  const cache = ReviewCacheSchema.parse(optional('review-yerel.json', {}));
  const combined = combineReviews(manual, collectCandidates(plan, samples), cache, modelDigest);
  reviews = combined.reviews;
  automaticReviews = combined.automatic.length;
}
const now = Date.now();
const result = scoreMarkets(plan, samples, reviews, now);
const leaders = summarizeLeaders(
  plan,
  LeaderSamplesSchema.parse(optional('buyukler.json', {})),
  LeaderReviewSchema.parse(optional('buyukler-review.json', [])),
).report;
const output = resolve(out, local ? 'firsat-raporu-yerel.json' : 'firsat-raporu.json');
writeFileSync(
  `${output}.tmp`,
  JSON.stringify(
    {
      createdAt: new Date(now).toISOString(),
      provisional: true,
      evidenceMode: local ? 'manual plus uncalibrated title decisions' : 'manual',
      modelDigest,
      automaticReviews,
      ...result,
      leadersContextOnly: leaders,
    },
    null,
    2,
  ),
  'utf8',
);
renameSync(`${output}.tmp`, output);
console.log(`${result.ranked.length}/${result.rows.length} research candidates scored`);
console.log(output);
