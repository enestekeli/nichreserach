import { detectLanguage, median, normalizeTopicText, titleFormatSignals } from '@hype/core';
import type { RawVideoCard } from '@hype/shared';

interface Channel {
  id: string;
  tier: string;
  uploads: readonly RawVideoCard[];
}

interface Sample {
  channelId: string;
  videoId: string;
  title: string;
  normalized: string;
  views: number;
}

const EDGE = new Set(
  (
    'what why how the and with from were have your will would could about after before ' +
    'real reason story explained documentary facts things secrets biggest every these those ' +
    'como para porque pero esta este esto donde cuando sobre vida anos dias muito mais tudo ' +
    'der die das den dem des ein eine und oder mit von zu im am wie was warum ' +
    'realmente verdade historia explicada documental doku wirklich leben jahre tage ' +
    'nasil neden gercek aslinda hayat yillar gunler daha sonra once kadar belgesel hikayesi'
  ).split(' '),
);

function phrases(title: string) {
  const words = normalizeTopicText(title).split(' ');
  const result = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    for (const size of [2, 3]) {
      const part = words.slice(i, i + size);
      const first = part[0] ?? '';
      const last = part.at(-1) ?? '';
      if (
        part.length !== size ||
        first.length < 3 ||
        last.length < 3 ||
        EDGE.has(first) ||
        EDGE.has(last) ||
        !part.every((word) => /^\p{L}+$/u.test(word))
      ) {
        continue;
      }
      const phrase = part.join(' ');
      if (phrase.length >= 9 && phrase.length <= 60) result.add(phrase);
    }
  }
  return result;
}

/** Conservative title evidence, not a market-size estimator. */
export function buildMicroNicheEvidence(channels: readonly Channel[]) {
  const owners = new Map<string, Set<string>>();
  const byChannel = new Map<string, number>();
  for (const channel of channels) {
    byChannel.set(channel.id, (byChannel.get(channel.id) ?? 0) + 1);
    for (const video of channel.uploads) {
      const ids = owners.get(video.videoId) ?? new Set<string>();
      ids.add(channel.id);
      owners.set(video.videoId, ids);
    }
  }
  const index = new Map<string, Map<string, Sample[]>>();
  let sampledChannels = 0;
  for (const channel of channels) {
    if (byChannel.get(channel.id) !== 1) continue;
    if (channel.tier !== 'strong' && channel.tier !== 'promising') continue;
    const cohort = [...new Map(channel.uploads.map((v) => [v.videoId, v])).values()]
      .filter(
        (v) =>
          (!v.channelId || v.channelId === channel.id) &&
          owners.get(v.videoId)?.size === 1 &&
          v.kind === 'video' &&
          (v.durationSec ?? 0) >= 480 &&
          (v.publishedAgeDays ?? 0) >= 2 &&
          titleFormatSignals(v.title).length === 0,
      )
      .sort(
        (a, b) =>
          (a.publishedAgeDays ?? Infinity) - (b.publishedAgeDays ?? Infinity) ||
          a.videoId.localeCompare(b.videoId),
      )
      .slice(0, 10);
    const local = new Map<string, Sample[]>();
    for (const video of cohort) {
      const lang = detectLanguage(video.title);
      const views = video.viewsApprox;
      if (!lang || views === null || !Number.isFinite(views) || views < 5000) continue;
      const normalized = normalizeTopicText(video.title);
      for (const phrase of phrases(video.title)) {
        const key = JSON.stringify([lang, phrase]);
        const items = local.get(key) ?? [];
        if (items.some((row) => row.normalized === normalized)) continue;
        items.push({
          channelId: channel.id,
          videoId: video.videoId,
          title: video.title,
          normalized,
          views,
        });
        local.set(key, items);
      }
    }
    if (local.size) sampledChannels++;
    for (const [key, samples] of local) {
      const members = index.get(key) ?? new Map<string, Sample[]>();
      members.set(channel.id, samples);
      index.set(key, members);
    }
  }
  let singleChannelLeads = 0;
  let repeatedTitleOnly = 0;
  let broadTerms = 0;
  const candidates = [];
  for (const [key, members] of index) {
    if (members.size > 40) {
      broadTerms++;
      continue;
    }
    if (members.size < 2) {
      if ([...members.values()].some((rows) => rows.length >= 2)) singleChannelLeads++;
      continue;
    }
    // Require repeated distinct titles in at least one channel, and distinct
    // title evidence from a second channel. Same-title clones do not add support.
    const titles = new Map<string, Sample[]>();
    for (const rows of members.values()) {
      for (const row of rows) {
        const samples = titles.get(row.normalized) ?? [];
        samples.push(row);
        titles.set(row.normalized, samples);
      }
    }
    const unique = [...titles.values()].filter((rows) => rows.length === 1).flat();
    const support = new Map<string, Sample[]>();
    for (const row of unique) {
      const rows = support.get(row.channelId) ?? [];
      rows.push(row);
      support.set(row.channelId, rows);
    }
    if (support.size < 2 || ![...support.values()].some((rows) => rows.length >= 2)) {
      if (titles.size < 3 || unique.length < titles.size) repeatedTitleOnly++;
      continue;
    }
    const [language, phrase] = JSON.parse(key) as [string, string];
    const channelIds = [...support.keys()].sort();
    const medianViews = median(
      [...support.values()].flatMap((rows) => median(rows.map((row) => row.views)) ?? []),
    );
    const evidenceScore = Math.round(
      Math.min(channelIds.length / 5, 1) * 35 +
        Math.min(unique.length / 12, 1) * 25 +
        Math.min((medianViews ?? 0) / 50000, 1) * 25 +
        (support.size / members.size) * 15,
    );
    candidates.push({
      language,
      phrase,
      channelIds,
      distinctTitles: unique.length,
      matureVideos: unique.length,
      medianViews,
      evidenceScore,
      sharedTitleCount: titles.size - unique.length,
      examples: channelIds.slice(0, 5).flatMap((id) => {
        const row = support.get(id)?.[0];
        return row ? [{ channelId: id, videoId: row.videoId, title: row.title }] : [];
      }),
      competition: 'unmeasured' as const,
      independentOwnershipVerified: false as const,
      monetizationVerified: false as const,
    });
  }
  candidates.sort(
    (a, b) =>
      b.evidenceScore - a.evidenceScore ||
      b.channelIds.length - a.channelIds.length ||
      b.phrase.length - a.phrase.length ||
      a.language.localeCompare(b.language) ||
      a.phrase.localeCompare(b.phrase),
  );
  // Collapse nested phrases only when supported by exactly the same channels.
  const diverse: typeof candidates = [];
  for (const row of candidates) {
    if (
      diverse.some(
        (other) =>
          other.language === row.language &&
          other.channelIds.join('|') === row.channelIds.join('|') &&
          (` ${other.phrase} `.includes(` ${row.phrase} `) ||
            ` ${row.phrase} `.includes(` ${other.phrase} `)),
      )
    ) {
      continue;
    }
    diverse.push(row);
    if (diverse.length === 100) break;
  }
  return {
    sampledChannels,
    singleChannelLeads,
    repeatedTitleOnly,
    broadTerms,
    candidates: diverse,
    caveat: 'Mature observed title evidence only; no market demand or ownership verification.',
  };
}
