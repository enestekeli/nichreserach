import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NetworkEvidenceSchema } from '@hype/shared';
import { z } from 'zod';
import {
  MARKET_LANGS,
  PlanSchema,
  ReviewSchema,
  SupplySchema,
  summarizeMarkets,
} from '../src/market-gap.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(root, 'exports', 'market');
const planPath = resolve(out, 'nisler.json');
const reviewPath = resolve(out, 'review.json');
const rawPath = resolve(out, 'arz-ham.json');
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
mkdirSync(out, { recursive: true });

if (process.argv[2] === 'prepare') {
  const ClusterSchema = z.object({
    clusters: z.array(
      z.object({
        id: z.string(),
        members: z.array(z.string()),
        languages: z.record(z.string(), z.number()),
        networkEvidence: NetworkEvidenceSchema.optional(),
        channels: z.array(
          z.object({
            id: z.string(),
            name: z.string().nullable().optional(),
            language: z.string().optional(),
            sampleTitles: z.array(z.string()).optional(),
          }),
        ),
      }),
    ),
  });
  const source = ClusterSchema.parse(read(resolve(root, 'exports', 'nis-kumeleri.json')));
  const candidates = source.clusters
    .filter((cluster) => cluster.members.length >= 2)
    .sort((a, b) => {
      const aCount = a.networkEvidence?.evidenceGroups ?? a.members.length;
      const bCount = b.networkEvidence?.evidenceGroups ?? b.members.length;
      return bCount - aCount || a.id.localeCompare(b.id);
    })
    .slice(0, 10);
  const previous = existsSync(planPath) ? PlanSchema.parse(read(planPath)) : [];
  const existing = new Map(previous.map((niche) => [niche.anahtar, niche]));
  for (const cluster of candidates) {
    if (existing.has(cluster.id)) continue;
    existing.set(cluster.id, {
      anahtar: cluster.id,
      ad: cluster.channels[0]?.sampleTitles?.[0] ?? cluster.id,
      sorgular: Object.fromEntries(MARKET_LANGS.map((lang) => [lang, []])),
    });
  }
  const save = (path: string, value: unknown) => {
    writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2), 'utf8');
    renameSync(`${path}.tmp`, path);
  };
  save(planPath, [...existing.values()]);
  save(resolve(out, 'nis-kanitlari.json'), candidates);
  console.log(
    `Prepared ${candidates.length} cluster candidates. Review and fill query arrays in ${planPath}`,
  );
} else if (process.argv[2] === 'report') {
  const plan = PlanSchema.parse(read(planPath));
  const samples = z.array(SupplySchema).parse(read(rawPath));
  const reviews = existsSync(reviewPath) ? ReviewSchema.parse(read(reviewPath)) : [];
  const report = summarizeMarkets(plan, samples, reviews);
  writeFileSync(
    resolve(out, 'pazar-raporu.json'),
    JSON.stringify({ createdAt: new Date().toISOString(), report }, null, 2),
    'utf8',
  );
  const reviewItems = new Map<string, object>();
  for (const sample of samples) {
    for (const video of sample.sonuclar ?? []) {
      const key = JSON.stringify([sample.nis, sample.dil, video.id]);
      reviewItems.set(key, {
        nis: sample.nis,
        dil: sample.dil,
        id: video.id,
        baslik: video.baslik,
        relevant: null,
      });
    }
  }
  const previous = new Map(
    reviews.map((review) => [JSON.stringify([review.nis, review.dil, review.id]), review.relevant]),
  );
  const template = [...reviewItems.entries()].map(([key, item]) => ({
    ...item,
    relevant: previous.get(key) ?? null,
  }));
  writeFileSync(resolve(out, 'review-girdi.json'), JSON.stringify(template, null, 2), 'utf8');
  console.log(
    `${report.length} market windows; ${report.filter((row) => row.status === 'sample_ready').length} with sufficient reviewed evidence`,
  );
} else {
  throw new Error('Usage: pnpm market:prepare or pnpm market:report');
}
