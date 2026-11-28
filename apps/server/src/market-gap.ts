import { z } from 'zod';

export const MARKET_LANGS = ['en', 'es', 'pt', 'de', 'tr'] as const;
const WindowSchema = z.enum(['bu hafta', 'bu yıl', 'hafta_uzun', 'yil_uzun']);
const VideoSchema = z.object({
  id: z.string().min(1),
  baslik: z.string(),
  kanal_id: z.string().nullable(),
  izlenme: z.number().finite().nonnegative().nullable(),
  yas_gun: z.number().finite().nonnegative().nullable(),
  sure_dk: z.number().finite().nonnegative().nullable(),
});
export const SupplySchema = z.object({
  nis: z.string(),
  dil: z.enum(MARKET_LANGS),
  pencere: WindowSchema,
  sorgu: z.string(),
  observedAt: z.iso.datetime().optional(),
  region: z.string().optional(),
  sonuclar: z.array(VideoSchema).optional(),
  hata: z.string().optional(),
});
export const PlanSchema = z.array(
  z.object({
    anahtar: z.string().min(1),
    ad: z.string().min(1),
    sorgular: z.record(z.string(), z.array(z.string().min(1))),
  }),
);
export const ReviewSchema = z.array(
  z.object({
    nis: z.string(),
    dil: z.enum(MARKET_LANGS),
    id: z.string(),
    relevant: z.boolean(),
  }),
);
export type Supply = z.infer<typeof SupplySchema>;
export type Plan = z.infer<typeof PlanSchema>;
export type Review = z.infer<typeof ReviewSchema>[number];
type Video = z.infer<typeof VideoSchema>;

function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted[mid];
  if (value === undefined) return null;
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? value) + value) / 2 : value;
}

/** Observed search samples, not total market supply or audience demand. */
export function summarizeMarkets(plan: Plan, samples: Supply[], reviews: Review[]) {
  const reviewKey = (niche: string, lang: string, id: string) => JSON.stringify([niche, lang, id]);
  const verdicts = new Map<string, boolean>();
  for (const review of reviews) {
    const key = reviewKey(review.nis, review.dil, review.id);
    if (verdicts.has(key) && verdicts.get(key) !== review.relevant) {
      throw new Error('Conflicting relevance review');
    }
    verdicts.set(key, review.relevant);
  }
  const rows = [];
  for (const niche of plan) {
    for (const language of MARKET_LANGS) {
      const query = niche.sorgular[language]?.[0];
      for (const window of ['bu hafta', 'bu yıl'] as const) {
        const matches = samples.filter(
          (sample) =>
            sample.nis === niche.anahtar &&
            sample.dil === language &&
            sample.sorgu === query &&
            (sample.pencere === window ||
              sample.pencere === (window === 'bu hafta' ? 'hafta_uzun' : 'yil_uzun')),
        );
        const latest = matches.at(-1);
        const successful = latest?.sonuclar !== undefined && latest.hata === undefined;
        const unique = new Map<string, Video>();
        if (successful) {
          for (const video of latest.sonuclar ?? []) unique.set(video.id, video);
        }
        const videos = [...unique.values()];
        const reviewed = videos.filter((video) =>
          verdicts.has(reviewKey(niche.anahtar, language, video.id)),
        );
        const relevant = reviewed.filter(
          (video) => verdicts.get(reviewKey(niche.anahtar, language, video.id)) === true,
        );
        const eligible = relevant.filter(
          (video) =>
            video.kanal_id !== null &&
            video.sure_dk !== null &&
            video.sure_dk >= 20 &&
            video.izlenme !== null &&
            video.yas_gun !== null &&
            video.yas_gun >= 2 &&
            (window === 'bu hafta' ? video.yas_gun <= 7 : video.yas_gun <= 365),
        );
        const perChannel = new Map<string, number[]>();
        for (const video of eligible) {
          const id = video.kanal_id ?? '';
          const values = perChannel.get(id) ?? [];
          values.push((video.izlenme ?? 0) / (video.yas_gun ?? 1));
          perChannel.set(id, values);
        }
        const channelRates = [...perChannel.values()].flatMap((values) => {
          const value = median(values);
          return value === null ? [] : [value];
        });
        const coverage = videos.length === 0 ? null : reviewed.length / videos.length;
        const ready =
          successful && coverage !== null && coverage >= 0.8 && channelRates.length >= 3;
        rows.push({
          niche: niche.anahtar,
          name: niche.ad,
          language,
          window,
          query: query ?? null,
          observedAt: latest?.observedAt ?? null,
          region: latest?.region ?? null,
          status: !query
            ? 'unplanned'
            : !latest
              ? 'missing'
              : !successful
                ? 'failed'
                : ready
                  ? 'sample_ready'
                  : 'insufficient_evidence',
          rawVideos: successful ? videos.length : null,
          reviewedVideos: successful ? reviewed.length : null,
          relevantVideos: successful ? relevant.length : null,
          reviewCoverage: coverage,
          eligibleVideos: successful ? eligible.length : null,
          sampledChannels: successful ? perChannel.size : null,
          medianChannelViewsPerDay: ready ? median(channelRates) : null,
          error: latest?.hata ?? null,
        });
      }
    }
  }
  return rows;
}
