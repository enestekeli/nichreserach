import type { DbHandle } from '@hype/db';
import { type CrawlConfig, CrawlConfigSchema, FunnelStatsSchema } from '@hype/shared';
import {
  deriveDiscoveryQueries,
  diverseDiscoveryTrials,
  iterateDiscoveryChannels,
} from '../src/discovery-intelligence.js';
import { discoveryReward, type ResearchFit } from '../src/research-fit.js';

const REGIONS = { en: 'US', es: 'MX', pt: 'BR', de: 'DE', tr: 'TR' } as const;
type Language = keyof typeof REGIONS;
type Profile = NonNullable<CrawlConfig['discoveryProfile']>;

// The slots are run shares, not guaranteed request or time shares.
const ROTATION: Profile[] = [
  'broad',
  'early',
  'related',
  'broad',
  'language',
  'early',
  'broad',
  'related',
  'broad',
  'early',
  'broad',
  'language',
  'related',
  'broad',
  'early',
  'broad',
  'related',
  'language',
  'early',
  'broad',
];

const QUERIES: Record<Language, string[]> = {
  en: [
    'why nobody talks about',
    'the real reason why',
    'what happened to',
    'how it actually works',
    'hidden history',
    'your life as',
    'geography explained',
    'what if you were',
    'scientific mysteries',
    'why this company failed',
    'what life was like',
    '3d reconstruction',
    'before humans existed',
    'psychology behind',
    'forgotten inventions',
    'engineering explained',
    'unusual traditions',
    'the science behind',
    'how people survived',
    'everyday objects explained',
    'lost worlds',
    'economic history',
    'the rise and fall of',
    'map explained',
  ],
  es: [
    'por qué nadie habla de',
    'la verdadera razón',
    'qué pasó con',
    'cómo funciona realmente',
    'historia desconocida',
    'tu vida como',
    'geografía explicada',
    'qué pasaría si fueras',
    'misterios científicos',
    'por qué fracasó esta empresa',
    'cómo era la vida',
    'reconstrucción 3d',
    'antes de los humanos',
    'psicología detrás de',
    'inventos olvidados',
    'ingeniería explicada',
    'tradiciones extrañas',
    'la ciencia detrás de',
    'cómo sobrevivían',
    'objetos cotidianos explicados',
    'mundos perdidos',
    'historia económica',
    'auge y caída de',
    'mapas explicados',
  ],
  pt: [
    'por que ninguém fala sobre',
    'o verdadeiro motivo',
    'o que aconteceu com',
    'como funciona de verdade',
    'história desconhecida',
    'sua vida como',
    'geografia explicada',
    'e se você fosse',
    'mistérios científicos',
    'por que esta empresa faliu',
    'como era a vida',
    'reconstrução 3d',
    'antes dos humanos',
    'psicologia por trás',
    'invenções esquecidas',
    'engenharia explicada',
    'tradições estranhas',
    'a ciência por trás',
    'como sobreviviam',
    'objetos do cotidiano explicados',
    'mundos perdidos',
    'história econômica',
    'ascensão e queda',
    'mapas explicados',
  ],
  de: [
    'warum niemand darüber spricht',
    'der wahre grund',
    'was wurde aus',
    'wie funktioniert es wirklich',
    'unbekannte geschichte',
    'dein leben als',
    'geografie erklärt',
    'was wäre wenn du',
    'wissenschaftliche rätsel',
    'warum diese firma scheiterte',
    'wie das leben damals war',
    '3d rekonstruktion',
    'vor den menschen',
    'psychologie dahinter',
    'vergessene erfindungen',
    'technik erklärt',
    'ungewöhnliche traditionen',
    'die wissenschaft dahinter',
    'wie menschen überlebten',
    'alltagsgegenstände erklärt',
    'verlorene welten',
    'wirtschaftsgeschichte',
    'aufstieg und fall',
    'landkarten erklärt',
  ],
  tr: [
    'neden kimse bundan bahsetmiyor',
    'asıl sebebi',
    'ne oldu',
    'aslında nasıl çalışır',
    'bilinmeyen tarih',
    'hayatın nasıl olurdu',
    'coğrafya anlatımı',
    'eğer olsaydın',
    'bilimsel gizemler',
    'bu şirket neden battı',
    'eskiden hayat nasıldı',
    '3d canlandırma',
    'insanlardan önce',
    'insan davranışlarının psikolojisi',
    'unutulmuş icatlar',
    'mühendislik anlatımı',
    'ilginç gelenekler',
    'arkasındaki bilim',
    'nasıl hayatta kaldılar',
    'gündelik eşyaların tarihi',
    'kayıp dünyalar',
    'ekonomi tarihi',
    'yükselişi ve çöküşü',
    'harita üzerinden anlatım',
  ],
};

type RunRow = { runId: string; statsJson: string | null };
type Evidence = { searches: number; requests: number; ids: Set<string> };

export function chooseDiscoveryConfig(
  raw: DbHandle['raw'],
  defaults: CrawlConfig,
  budget: number,
): CrawlConfig {
  const counts = raw
    .prepare(
      `select json_extract(config_json, '$.discoveryProfile') as profile,
            json_extract(config_json, '$.crawlLanguages[0]') as language,
            count(*) as n from runs
       where json_valid(config_json) and json_extract(config_json, '$.discoveryProfile') is not null
       group by profile, language`,
    )
    .all() as { profile: Profile; language: string; n: number }[];
  const total = counts.reduce((sum, row) => sum + row.n, 0);
  const profile = ROTATION[total % ROTATION.length] ?? 'broad';
  const languages = Object.keys(REGIONS) as Language[];
  // Independent rotation for each profile prevents language/profile aliasing.
  const language =
    [...languages].sort((a, b) => {
      const n = (lang: Language) =>
        counts.find((row) => row.profile === profile && row.language === lang)?.n ?? 0;
      return n(a) - n(b);
    })[0] ?? 'en';

  const rows = raw
    .prepare(
      `select run_id as runId, stats_json as statsJson
       from runs where json_valid(config_json) and json_extract(config_json, '$.discoveryProfile') is not null
         and json_extract(config_json, '$.crawlLanguages[0]') = ?
         and status in ('completed', 'aborted') and stats_json is not null
       order by started_at desc limit 80`,
    )
    .all(language) as RunRow[];
  const tiers = new Map<string, ResearchFit>();
  function* pool() {
    for (const channel of iterateDiscoveryChannels(raw, Date.now())) {
      tiers.set(channel.id, channel.tier);
      yield channel;
    }
  }
  const captured = raw.prepare(
    `select distinct seed_query as query, channel_id as channelId from videos
       where run_id = ? and score_type = 'channel' and status != 'discarded'`,
  );
  const evidence = new Map<string, Evidence>();
  for (const row of rows) {
    let parsed: ReturnType<typeof FunnelStatsSchema.safeParse>;
    try {
      parsed = FunnelStatsSchema.safeParse(JSON.parse(row.statsJson ?? 'null'));
    } catch {
      continue;
    }
    if (!parsed.success) continue;
    const stats = parsed.data;
    const hits = new Map<string, Set<string>>();
    for (const hit of captured.iterate(row.runId) as IterableIterator<{
      query: string | null;
      channelId: string;
    }>) {
      if (hit.query === null) continue;
      const ids = hits.get(hit.query) ?? new Set<string>();
      ids.add(hit.channelId);
      hits.set(hit.query, ids);
    }
    for (const item of stats.seedPerformance ?? []) {
      if (item.searches < 1) continue;
      const prev = evidence.get(item.query) ?? { searches: 0, requests: 0, ids: new Set<string>() };
      prev.searches += item.searches;
      prev.requests += item.budgetRequests;
      for (const id of hits.get(item.query) ?? []) prev.ids.add(id);
      evidence.set(item.query, prev);
    }
  }

  const candidates = QUERIES[language];
  const dynamic = deriveDiscoveryQueries(pool(), language, candidates).map((item) => item.query);
  const score = (query: string) => {
    const item = evidence.get(query);
    if (!item) return 0;
    const reward = [...item.ids].reduce(
      (sum, id) => sum + discoveryReward(tiers.get(id) ?? 'insufficient'),
      0,
    );
    return reward / (item.requests + 50);
  };
  // A failed experiment is not a permanent blacklist: the rolling history
  // eventually expires, allowing the query to be tried again.
  const exhausted = (query: string) => {
    const item = evidence.get(query);
    return !!item && item.searches >= 3 && item.requests >= 100 && score(query) === 0;
  };
  const explorationOrder = (a: string, b: string) =>
    Number(exhausted(a)) - Number(exhausted(b)) ||
    (evidence.get(a)?.searches ?? 0) - (evidence.get(b)?.searches ?? 0);
  const offset = total % candidates.length;
  const rotated = [...candidates.slice(offset), ...candidates.slice(0, offset)];
  const unexplored = [...rotated].sort(explorationOrder);
  const proven = [...rotated, ...dynamic].sort((a, b) => score(b) - score(a));
  const winners = proven.filter((query) => score(query) > 0);
  const dynamicTrials = diverseDiscoveryTrials(
    dynamic.filter((query) => !exhausted(query)).sort(explorationOrder),
    2,
  );
  const chosen = new Set(dynamicTrials);
  const take = (queries: string[], count: number) => {
    let added = 0;
    for (const query of queries) {
      if (added >= count || chosen.size >= 6) break;
      if (chosen.has(query)) continue;
      chosen.add(query);
      added += 1;
    }
  };
  if (profile !== 'related')
    take(
      unexplored.filter((query) => !exhausted(query)),
      2,
    );
  take(winners, profile === 'related' ? 4 : 2);
  take(
    unexplored.filter((query) => !exhausted(query)),
    6,
  );
  take(unexplored, 6);
  const selected = [...chosen];

  return CrawlConfigSchema.parse({
    ...defaults,
    discoveryProfile: profile,
    region: REGIONS[language],
    crawlLanguages: [language],
    topicIncludeTerms: [],
    seedQueries: [...new Set(selected)].slice(0, 6),
    maxDepth: profile === 'related' ? 3 : 2,
    epsilon: profile === 'broad' ? 0.4 : 0.25,
    maxChannelAgeDays: profile === 'early' ? 30 : 180,
    minChannelUploads: profile === 'early' ? 3 : 4,
    minChannelMedianViews: profile === 'early' ? 5000 : 10000,
    maxSubs: profile === 'early' ? 50000 : defaults.maxSubs,
    requestBudget: Math.min(defaults.requestBudget, budget),
    channelRequestBudget: Math.min(
      defaults.channelRequestBudget,
      Math.max(10, Math.floor(budget / 3)),
    ),
  });
}
