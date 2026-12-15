import type { buildResearchPack } from './research-pack.js';

type Channel = ReturnType<typeof buildResearchPack>['channels'][number];
export type AuditCandidate = Pick<Channel, 'id' | 'name' | 'ownChannel' | 'recent10MedianViews'> & {
  researchFit: Pick<Channel['researchFit'], 'tier'>;
  monetization: {
    externalAudit: Pick<
      NonNullable<Channel['monetization']['externalAudit']>,
      'stale' | 'incomplete' | 'observedAt'
    > | null;
    titleRepetition: { reviewRequired: boolean };
  };
};

const DAY = 86_400_000;
const ID = /^UC[A-Za-z0-9_-]{22}$/;

export function buildAuditQueue(
  channels: readonly AuditCandidate[],
  attempts: ReadonlyMap<string, number>,
  now: number,
  limit = 20,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Audit queue limit must be between 1 and 100');
  }
  const seen = new Set<string>();
  const due = [];
  for (const channel of channels) {
    if (
      !ID.test(channel.id) ||
      seen.has(channel.id) ||
      channel.ownChannel ||
      !['strong', 'promising'].includes(channel.researchFit.tier)
    ) {
      continue;
    }
    seen.add(channel.id);
    const lastAttempt = attempts.get(channel.id);
    if (lastAttempt !== undefined && now - lastAttempt < DAY) continue;
    const audit = channel.monetization.externalAudit;
    if (audit && !audit.stale && !audit.incomplete) continue;
    const reason = !audit ? 'missing' : audit.stale ? 'stale' : 'incomplete';
    if (audit && reason === 'incomplete' && now - Date.parse(audit.observedAt) < DAY) {
      continue;
    }
    due.push({
      channelId: channel.id,
      name: channel.name,
      tier: channel.researchFit.tier,
      medianViews: channel.recent10MedianViews,
      reason,
      titleReview: channel.monetization.titleRepetition.reviewRequired,
    });
  }
  due.sort(
    (a, b) =>
      Number(b.tier === 'strong') - Number(a.tier === 'strong') ||
      Number(b.reason === 'missing') - Number(a.reason === 'missing') ||
      Number(b.titleReview) - Number(a.titleReview) ||
      (b.medianViews ?? 0) - (a.medianViews ?? 0) ||
      a.channelId.localeCompare(b.channelId),
  );
  return {
    eligible: due.length,
    jobs: due.slice(0, limit),
    retryIntervalHours: 24,
    caveat: 'Queue priority reflects research value, not verified monetization or safety.',
  };
}
