import { detectLanguage, median, normalizeTopicText, titleFormatSignals } from '@hype/core';
import type { RawVideoCard } from '@hype/shared';
import { buildMicroNicheEvidence } from './micro-niche-evidence.js';
import type { ResearchFit } from './research-fit.js';

const LANGUAGES = ['en', 'es', 'pt', 'de', 'tr'] as const;

// Shared topic IDs bridge languages without pretending to translate arbitrary text.
const TOPICS = [
  [
    'ancient_history',
    /\b(ancient|medieval|roman empire|antiguo|antigua|medieval|imperio romano|antigo|antiga|mittelalter|antike|antik|orta cag|roma imparatorlugu)\b/,
  ],
  [
    'bible_religion',
    /\b(bible|biblical|jesus|scripture|biblia|biblico|jesus cristo|bibel|biblisch|incil|isa mesih|kuran)\b/,
  ],
  [
    'prehistoric_life',
    /\b(dinosaur\w*|prehistoric|ice age|prehistor\w*|era glacial|dinosaurier|eiszeit|dinozor\w*|buz devri)\b/,
  ],
  [
    'earth_space',
    /\b(volcano\w*|geolog\w*|earthquake\w*|planet\w*|black hole|volcan\w*|terremot\w*|buraco negro|schwarzes loch|erdbeben|vulkan\w*|deprem\w*|gezegen\w*|yanardag\w*)\b/,
  ],
  [
    'engineering',
    /\b(engineering|bridge\w*|tunnel\w*|invention\w*|ingenieria|ingenharia|puente\w*|ponte\w*|erfindung\w*|brucke\w*|muhendislik|kopru\w*|icat\w*)\b/,
  ],
  [
    'business_economics',
    /\b(econom\w*|bankrupt\w*|financial|business empire|finanz\w*|wirtschaft\w*|unternehmen|falencia|quiebra|finans\w*|iflas\w*)\b/,
  ],
  [
    'survival_daily_life',
    /\b(surviv\w*|daily life|life inside|vida cotidiana|sobreviv\w*|uberleb\w*|alltag\w*|hayatta kal\w*|gundelik hayat)\b/,
  ],
  [
    'psychology',
    /\b(psycholog\w*|human behavior|psicolog\w*|verhalten|psikoloj\w*|insan davranis\w*)\b/,
  ],
  ['hypothetical', /\b(what if|que pasaria si|e se voce|was ware wenn|eger .* olsaydi)\b/],
  [
    'technology_ai',
    /\b(artificial intelligence|inteligencia artificial|kunstliche intelligenz|yapay zeka|robot\w*|comput\w*|bilgisayar\w*)\b/,
  ],
  [
    'geography',
    /\b(geograph\w*|geograf\w*|border\w*|frontera\w*|fronteira\w*|landkarten|cografya|sinir\w*)\b/,
  ],
] as const;

interface NicheChannel {
  id: string;
  name: string | null;
  tier: ResearchFit;
  medianViews: number | null;
  uploads: readonly RawVideoCard[];
  measuredH24: boolean;
  measuredD7: boolean;
  medianD7ViewsPerDay?: number | null;
  ageDays?: number | null;
  topViewShare?: number | null;
}

const STOP = new Set(
  (
    'what how why the and this that with from were have your will would could about after before really real never life days years ' +
    'como para porque pero esta este esto donde cuando sobre vida anos dias muito mais tudo ' +
    'warum wirklich leben jahre tage diese dieser einer einem eines nicht wurde werden uber ' +
    'nasil neden gercek aslinda hayat yillar gunler daha sonra once kadar '
  ).split(' '),
);

function phrases(title: string): Set<string> {
  const words = normalizeTopicText(title).split(' ');
  const result = new Set<string>();
  for (let i = 0; i < words.length - 1; i++) {
    const a = words[i] ?? '';
    const b = words[i + 1] ?? '';
    if (
      a.length >= 4 &&
      b.length >= 4 &&
      /^\p{L}+$/u.test(a) &&
      /^\p{L}+$/u.test(b) &&
      !STOP.has(a) &&
      !STOP.has(b)
    ) {
      result.add(`${a} ${b}`);
    }
  }
  return result;
}

export function buildNicheIntelligence(input: readonly NicheChannel[]) {
  const countsById = new Map<string, number>();
  for (const channel of input) {
    countsById.set(channel.id, (countsById.get(channel.id) ?? 0) + 1);
  }
  const qualified = input.filter(
    (c) => countsById.get(c.id) === 1 && (c.tier === 'strong' || c.tier === 'promising'),
  );
  const microNicheEvidence = buildMicroNicheEvidence(qualified);
  const groups = new Map<string, Set<string>>();
  const profiles = new Map<
    string,
    { channel: NicheChannel; language: string; terms: string[]; topics: string[] }
  >();
  const index = new Map<string, Set<string>>();
  for (const channel of qualified) {
    const videos = [
      ...new Map(
        channel.uploads
          .filter((v) => !v.channelId || v.channelId === channel.id)
          .map((v) => [v.videoId, v]),
      ).values(),
    ]
      .filter(
        (v) =>
          v.kind === 'video' &&
          (v.durationSec ?? 0) >= 480 &&
          titleFormatSignals(v.title).length === 0,
      )
      .sort((a, b) => (a.publishedAgeDays ?? Infinity) - (b.publishedAgeDays ?? Infinity))
      .slice(0, 15);
    const videoLanguages = new Map(videos.map((v) => [v.videoId, detectLanguage(v.title)]));
    const counts = new Map<string, number>();
    for (const video of videos) {
      const language = videoLanguages.get(video.videoId) ?? 'unknown';
      counts.set(language, (counts.get(language) ?? 0) + 1);
    }
    const ordered = [...counts].sort((a, b) => b[1] - a[1]);
    const first = ordered[0];
    const language =
      first && first[1] >= 3 && first[1] / videos.length >= 0.6 ? first[0] : 'unknown';
    const topicCounts = new Map<string, number>();
    const termCounts = new Map<string, number>();
    for (const video of videos) {
      const normalized = normalizeTopicText(video.title);
      for (const [topic, regex] of TOPICS) {
        if (regex.test(normalized)) topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
      }
      if (language === 'unknown' || videoLanguages.get(video.videoId) !== language) continue;
      for (const phrase of phrases(video.title)) {
        termCounts.set(phrase, (termCounts.get(phrase) ?? 0) + 1);
      }
    }
    const topics = [...topicCounts]
      .filter(([, n]) => n >= 2 && n / videos.length >= 0.25)
      .map(([topic]) => topic);
    const terms = [...termCounts]
      .filter(([, n]) => n >= 2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 20)
      .map(([term]) => term);
    profiles.set(channel.id, { channel, language, terms, topics });
    for (const topic of topics) {
      const ids = groups.get(topic) ?? new Set<string>();
      ids.add(channel.id);
      groups.set(topic, ids);
    }
    for (const term of language === 'unknown' ? [] : terms) {
      const key = JSON.stringify([language, term]);
      const ids = index.get(key) ?? new Set<string>();
      ids.add(channel.id);
      index.set(key, ids);
    }
  }
  const topicGroups = [...groups].map(([topic, ids]) => {
    const members = [...ids].flatMap((id) => {
      const profile = profiles.get(id);
      return profile ? [profile] : [];
    });
    const languages = LANGUAGES.map((language) => {
      const local = members.filter((p) => p.language === language);
      return {
        language,
        channels: local.length,
        strong: local.filter((p) => p.channel.tier === 'strong').length,
        measuredH24: local.filter((p) => p.channel.measuredH24).length,
        measuredD7: local.filter((p) => p.channel.measuredD7).length,
        medianViews: median(local.flatMap((p) => p.channel.medianViews ?? [])),
      };
    });
    const supportedLanguages = languages.filter((row) => row.channels >= 2).length;
    return {
      topic,
      channels: members.length,
      channelIds: [...ids].sort(),
      languages,
      otherOrUnknown: members.filter((p) => !LANGUAGES.some((lang) => lang === p.language)).length,
      // These are coverage gaps in this pool, not evidence of low market competition.
      exploreLanguages:
        supportedLanguages > 0
          ? languages.filter((row) => row.channels === 0).map((row) => row.language)
          : [],
    };
  });
  const microNiches: { language: string; phrase: string; channelIds: string[] }[] = [];
  const pairs = new Map<string, { channelIds: [string, string]; shared: string[] }>();
  for (const [key, ids] of index) {
    // Ignore overly common terms and bound pair expansion.
    if (ids.size < 2 || ids.size > 40) continue;
    const [language, phrase] = JSON.parse(key) as [string, string];
    const sorted = [...ids].sort();
    microNiches.push({ language, phrase, channelIds: sorted });
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const left = sorted[i];
        const right = sorted[j];
        if (!left || !right) continue;
        const pairKey = JSON.stringify([left, right]);
        const pair = pairs.get(pairKey) ?? { channelIds: [left, right], shared: [] };
        pair.shared.push(phrase);
        pairs.set(pairKey, pair);
      }
    }
  }
  const similarChannels = [...pairs.values()]
    .filter((pair) => pair.shared.length >= 2)
    .map((pair) => {
      const left = profiles.get(pair.channelIds[0]);
      const right = profiles.get(pair.channelIds[1]);
      const union = new Set([...(left?.terms ?? []), ...(right?.terms ?? [])]);
      return {
        ...pair,
        similarity: union.size ? pair.shared.length / union.size : 0,
        sharedTopics: (left?.topics ?? []).filter((topic) => right?.topics.includes(topic)),
      };
    })
    .filter((pair) => pair.similarity >= 0.2)
    .sort((a, b) => b.similarity - a.similarity || b.shared.length - a.shared.length);
  const opportunityCandidates = topicGroups.flatMap((group) =>
    group.languages.flatMap((row) => {
      const members = group.channelIds.flatMap((id) => {
        const profile = profiles.get(id);
        return profile?.language === row.language ? [profile.channel] : [];
      });
      if (members.length < 2) return [];
      return [
        {
          topic: group.topic,
          language: row.language,
          channelIds: members.map((channel) => channel.id).sort(),
          ...scoreOpportunity(members),
        },
      ];
    }),
  );
  const crossLanguageResearchLeads = topicGroups.flatMap((group) => {
    const supported = group.languages.filter((row) => row.channels > 0);
    if (supported.length < 2) return [];
    return [
      {
        topic: group.topic,
        languages: supported.map((row) => ({
          language: row.language,
          channelIds: group.channelIds.filter((id) => profiles.get(id)?.language === row.language),
        })),
        evidence: 'shared_topic_metadata' as const,
        copyingVerified: false as const,
      },
    ];
  });
  return {
    qualifiedChannels: qualified.length,
    ambiguousChannelIds: [...countsById]
      .filter(([, count]) => count > 1)
      .map(([id]) => id)
      .sort(),
    opportunityCandidates: opportunityCandidates.sort(
      (a, b) =>
        b.evidenceScore - a.evidenceScore ||
        b.measurementCoverage - a.measurementCoverage ||
        a.topic.localeCompare(b.topic) ||
        a.language.localeCompare(b.language),
    ),
    crossLanguageResearchLeads,
    microNicheEvidence,
    classifiedChannels: [...profiles.values()].filter((p) => p.topics.length > 0).length,
    unclassifiedChannels: [...profiles.values()]
      .filter((p) => !p.topics.length)
      .map((p) => p.channel.id),
    topicGroups: topicGroups.sort(
      (a, b) => b.channels - a.channels || a.topic.localeCompare(b.topic),
    ),
    microNiches: microNiches
      .sort((a, b) => b.channelIds.length - a.channelIds.length)
      .slice(0, 100),
    similarChannelCount: similarChannels.length,
    similarChannels: similarChannels.slice(0, 200),
    caveat:
      'Repeated metadata terms only. Overlapping groups; no semantic translation, ownership or market demand verification.',
  };
}

function finiteNonnegative(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** A bounded evidence score for prioritizing manual research, not market profitability. */
export function scoreOpportunity(channels: readonly NicheChannel[]) {
  const n = channels.length;
  const views = channels.flatMap((c) => (finiteNonnegative(c.medianViews) ? [c.medianViews] : []));
  const growth = channels.flatMap((c) =>
    c.measuredD7 && finiteNonnegative(c.medianD7ViewsPerDay) ? [c.medianD7ViewsPerDay] : [],
  );
  const ages = channels.flatMap((c) => (finiteNonnegative(c.ageDays) ? [c.ageDays] : []));
  const concentration = channels.flatMap((c) =>
    finiteNonnegative(c.topViewShare) && c.topViewShare <= 1 ? [c.topViewShare] : [],
  );
  const medianViews = median(views);
  const medianGrowth = median(growth);
  const medianAge = median(ages);
  const medianConcentration = median(concentration);
  // Partial coverage must not earn the same points as a fully measured group.
  const coverage = (count: number) => (n ? count / n : 0);
  const components = {
    distinctChannelSupport: Math.min(n / 5, 1) * 20,
    strongFormatShare: n ? (channels.filter((c) => c.tier === 'strong').length / n) * 20 : 0,
    observedViews:
      medianViews === null ? 0 : Math.min(medianViews / 50000, 1) * 20 * coverage(views.length),
    measuredGrowth:
      medianGrowth === null ? 0 : Math.min(medianGrowth / 5000, 1) * 20 * coverage(growth.length),
    youngChannels:
      medianAge === null ? 0 : Math.max(0, 1 - medianAge / 365) * 10 * coverage(ages.length),
    viewConsistency:
      medianConcentration === null
        ? 0
        : (1 - medianConcentration) * 10 * coverage(concentration.length),
  };
  return {
    evidenceScore: Math.round(Object.values(components).reduce((sum, value) => sum + value, 0)),
    components,
    medianViews,
    medianD7ViewsPerDay: medianGrowth,
    medianAgeDays: medianAge,
    measurementCoverage: coverage(growth.length),
    sampleCoverage: {
      views: views.length,
      growth: growth.length,
      age: ages.length,
      consistency: concentration.length,
    },
    competition: 'unmeasured' as const,
    independentOwnershipVerified: false as const,
    marketDemandVerified: false as const,
    monetizationVerified: false as const,
  };
}
