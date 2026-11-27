import { createHash } from 'node:crypto';
import { z } from 'zod';
import { MARKET_REVIEW_VERSION } from './local-intelligence.js';
import { MARKET_LANGS, type Plan, type Review, type Supply } from './market-gap.js';

export const DecisionSchema = z.object({
  verdict: z.enum(['relevant', 'irrelevant', 'uncertain']),
  confidence: z.enum(['low', 'medium', 'high']),
  reason: z.string().trim().min(1).max(160),
});
export type Decision = z.infer<typeof DecisionSchema>;
export const ReviewCacheSchema = z.record(
  z.string(),
  z.object({
    decision: DecisionSchema,
    model: z.string(),
    modelDigest: z.string(),
    reviewedAt: z.string(),
  }),
);
export type ReviewCache = z.infer<typeof ReviewCacheSchema>;

export interface Candidate {
  nis: string;
  dil: (typeof MARKET_LANGS)[number];
  id: string;
  niche: string;
  query: string;
  title: string;
}

export function reviewKey(item: Pick<Candidate, 'nis' | 'dil' | 'id'>): string {
  return JSON.stringify([item.nis, item.dil, item.id]);
}

export function candidateFingerprint(item: Candidate, digest: string): string {
  return createHash('sha256')
    .update(JSON.stringify([MARKET_REVIEW_VERSION, digest, item]))
    .digest('hex');
}

/** Match the same latest samples used by summarizeMarkets. */
export function collectCandidates(plan: Plan, samples: Supply[]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  const conflicts = new Set<string>();
  for (const niche of plan) {
    for (const language of MARKET_LANGS) {
      const query = niche.sorgular[language]?.[0];
      if (!query) continue;
      for (const [window, alternate] of [
        ['bu hafta', 'hafta_uzun'],
        ['bu yıl', 'yil_uzun'],
      ]) {
        const sample = samples.findLast(
          (row) =>
            row.nis === niche.anahtar &&
            row.dil === language &&
            row.sorgu === query &&
            (row.pencere === window || row.pencere === alternate),
        );
        if (!sample?.sonuclar || sample.hata !== undefined) continue;
        for (const video of sample.sonuclar) {
          const candidate: Candidate = {
            nis: niche.anahtar,
            dil: language,
            id: video.id,
            niche: niche.ad.trim().slice(0, 200),
            query: query.trim().slice(0, 200),
            title: video.baslik.trim().slice(0, 250),
          };
          const key = reviewKey(candidate);
          const previous = byKey.get(key);
          if (
            !candidate.title ||
            !candidate.niche ||
            !candidate.query ||
            (previous && previous.title !== candidate.title)
          ) {
            conflicts.add(key);
          }
          byKey.set(key, candidate);
        }
      }
    }
  }
  return [...byKey.entries()]
    .filter(([key]) => !conflicts.has(key))
    .map(([, candidate]) => candidate);
}

/** Manual review always wins. Model uncertainty never becomes a boolean. */
export function combineReviews(
  manual: Review[],
  candidates: Candidate[],
  cache: ReviewCache,
  digest: string,
) {
  const manualKeys = new Set(manual.map(reviewKey));
  const automatic: Review[] = [];
  for (const candidate of candidates) {
    if (manualKeys.has(reviewKey(candidate))) continue;
    const entry = cache[candidateFingerprint(candidate, digest)];
    if (!entry || entry.modelDigest !== digest) continue;
    const { decision } = entry;
    if (decision.confidence !== 'high' || decision.verdict === 'uncertain') continue;
    automatic.push({
      nis: candidate.nis,
      dil: candidate.dil,
      id: candidate.id,
      relevant: decision.verdict === 'relevant',
    });
  }
  return { reviews: [...manual, ...automatic], automatic };
}
