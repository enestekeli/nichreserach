import { describe, expect, it, vi } from 'vitest';
import { LocalOllama } from './local-intelligence.js';
import type { Plan, Supply } from './market-gap.js';
import {
  candidateFingerprint,
  collectCandidates,
  combineReviews,
  type ReviewCache,
} from './market-review.js';

const plan: Plan = [{ anahtar: 'n', ad: 'Architecture explained', sorgular: { en: ['houses'] } }];
const sample: Supply = {
  nis: 'n',
  dil: 'en',
  pencere: 'bu hafta',
  sorgu: 'houses',
  sonuclar: [
    {
      id: 'v',
      baslik: 'Why houses have basements',
      kanal_id: 'c',
      izlenme: 1000,
      yas_gun: 4,
      sure_dk: 25,
    },
  ],
};

describe('market title review', () => {
  it('ignores stale queries and failed latest samples', () => {
    expect(collectCandidates(plan, [{ ...sample, sorgu: 'other' }])).toEqual([]);
    expect(collectCandidates(plan, [sample, { ...sample, hata: 'offline' }])).toEqual([]);
  });

  it('deduplicates across windows and drops conflicting titles', () => {
    expect(collectCandidates(plan, [sample, { ...sample, pencere: 'bu yıl' }])).toHaveLength(1);
    const conflicting: Supply = {
      ...sample,
      pencere: 'bu yıl',
      sonuclar: (sample.sonuclar ?? []).map((video) => ({ ...video, baslik: 'Different title' })),
    };
    expect(collectCandidates(plan, [sample, conflicting])).toEqual([]);
  });

  it('keeps manual verdicts and rejects stale or uncertain AI evidence', () => {
    const candidates = collectCandidates(plan, [sample]);
    const candidate = candidates[0];
    if (!candidate) throw new Error('Missing candidate');
    const key = candidateFingerprint(candidate, 'digest');
    const cache: ReviewCache = {
      [key]: {
        decision: { verdict: 'relevant', confidence: 'high', reason: 'Topic matches' },
        model: 'qwen3:8b',
        modelDigest: 'digest',
        reviewedAt: '2026-11-27',
      },
    };
    expect(combineReviews([], candidates, cache, 'digest').automatic).toHaveLength(1);
    expect(combineReviews([], candidates, cache, 'new').automatic).toEqual([]);
    const manual = [{ nis: 'n', dil: 'en' as const, id: 'v', relevant: false }];
    expect(combineReviews(manual, candidates, cache, 'digest').reviews).toEqual(manual);
    const entry = cache[key];
    if (!entry) throw new Error('Missing cache');
    entry.decision.confidence = 'medium';
    expect(combineReviews([], candidates, cache, 'digest').automatic).toEqual([]);
    entry.decision.confidence = 'high';
    entry.decision.verdict = 'uncertain';
    expect(combineReviews([], candidates, cache, 'digest').automatic).toEqual([]);
  });

  it('validates a complete ordered local batch', async () => {
    const decisions = [
      { index: 1, verdict: 'uncertain', confidence: 'low', reason: 'Ambiguous' },
      { index: 0, verdict: 'relevant', confidence: 'high', reason: 'Explains houses' },
    ];
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        done: true,
        done_reason: 'stop',
        message: { content: JSON.stringify({ decisions }) },
      }),
    );
    const input = {
      niche: 'Architecture',
      language: 'en' as const,
      query: 'houses',
      titles: ['Why houses have basements', 'Wow'],
    };
    const result = await new LocalOllama(request).reviewMarketTitles('qwen3:8b', input);
    expect(result.map((decision) => decision.index)).toEqual([0, 1]);
    expect(request.mock.calls[0]?.[0]).toBe('http://127.0.0.1:11434/api/chat');
  });

  it('rejects duplicate indices instead of accepting a partial batch', async () => {
    const decision = { index: 0, verdict: 'relevant', confidence: 'high', reason: 'Matches' };
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        done: true,
        done_reason: 'stop',
        message: { content: JSON.stringify({ decisions: [decision, decision] }) },
      }),
    );
    await expect(
      new LocalOllama(request).reviewMarketTitles('qwen3:8b', {
        niche: 'Architecture',
        language: 'en',
        query: 'houses',
        titles: ['House', 'Roof'],
      }),
    ).rejects.toThrow('Incomplete or duplicate');
  });
});
