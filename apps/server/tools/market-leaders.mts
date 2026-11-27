import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PlanSchema } from '../src/market-gap.js';
import {
  LeaderReviewSchema,
  LeaderSamplesSchema,
  summarizeLeaders,
} from '../src/market-leaders.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(root, 'exports', 'market');
const read = (name: string): unknown => JSON.parse(readFileSync(resolve(out, name), 'utf8'));
const save = (name: string, value: unknown) => {
  const path = resolve(out, name);
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2), 'utf8');
  renameSync(`${path}.tmp`, path);
};
const plan = PlanSchema.parse(read('nisler.json'));
const samples = LeaderSamplesSchema.parse(read('buyukler.json'));
const reviews = LeaderReviewSchema.parse(
  existsSync(resolve(out, 'buyukler-review.json')) ? read('buyukler-review.json') : [],
);
const result = summarizeLeaders(plan, samples, reviews);
save('buyukler-inceleme.json', result.template);
save('buyukler-raporu.json', {
  createdAt: new Date().toISOString(),
  provisional: true,
  evidence: 'manually reviewed English legacy search sample; provenance unverified',
  report: result.report,
});
console.log(`Leader evidence: ${result.report.length} niche rows`);
