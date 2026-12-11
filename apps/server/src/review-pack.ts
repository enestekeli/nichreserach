import type { buildResearchPack } from './research-pack.js';

type Pack = ReturnType<typeof buildResearchPack>;

/** A balanced inspection queue, not a statistical estimate of classification accuracy. */
export function buildReviewPack(pack: Pack, perTier = 12) {
  if (!Number.isInteger(perTier) || perTier < 1 || perTier > 100) {
    throw new Error('perTier must be between 1 and 100');
  }
  const groups = ['strong', 'promising', 'review', 'off_format', 'insufficient'] as const;
  const channels = groups.flatMap((tier) => {
    const pool = pack.channels.filter((c) => c.researchFit.tier === tier);
    const byLanguage = new Map<string, typeof pool>();
    for (const channel of pool) {
      const ranked = Object.entries(channel.titleLanguages).sort((a, b) => b[1] - a[1]);
      const first = ranked[0];
      const language = first && first[1] > (ranked[1]?.[1] ?? 0) ? first[0] : 'unknown';
      const items = byLanguage.get(language) ?? [];
      items.push(channel);
      byLanguage.set(language, items);
    }
    const selected: typeof pool = [];
    const queues = [...byLanguage.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    // Round-robin language hints, preserving the pack's performance order within each.
    for (let offset = 0; selected.length < perTier; offset++) {
      let added = false;
      for (const [, items] of queues) {
        const item = items[offset];
        if (!item || selected.length >= perTier) continue;
        selected.push(item);
        added = true;
      }
      if (!added) break;
    }
    return selected.map((channel) => ({
      id: channel.id,
      name: channel.name,
      url: channel.url,
      snapshotAt: channel.snapshotAt,
      predictedTier: tier,
      reasons: channel.researchFit.reasons,
      titleLanguages: channel.titleLanguages,
      medianViews: channel.recent10MedianViews,
      videos: channel.recentVideos.slice(0, 5).map((video) => ({
        id: video[0],
        url: `https://www.youtube.com/watch?v=${video[0]}`,
        title: video[1],
        durationSec: video[4],
        thumbnailUrl: video[6],
      })),
      review: {
        productionFormat: null,
        narrativeSuitable: null,
        titleLanguageCorrect: null,
        notes: '',
      },
    }));
  });
  return {
    schema: 'hype-radar.manual-review.v1',
    createdAt: pack.createdAt,
    scope: {
      pool: pack.channels.length,
      selected: channels.length,
      perTier,
      counts: Object.fromEntries(
        groups.map((tier) => [tier, channels.filter((c) => c.predictedTier === tier).length]),
      ),
    },
    caveat:
      'Language-balanced, performance-ordered review queue. Not random or representative; do not extrapolate error rates to the full pool.',
    channels,
    crossLanguageCandidates: pack.crossLanguageCandidates,
  };
}
