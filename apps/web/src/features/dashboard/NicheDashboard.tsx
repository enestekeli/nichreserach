import { useEffect, useState } from 'react';
import { CompetitorPanel, type CompetitorReport } from './CompetitorPanel.js';

interface Opportunity {
  topic: string;
  language: string;
  channelIds: string[];
  evidenceScore: number;
  measurementCoverage: number;
  medianViews: number | null;
  medianD7ViewsPerDay: number | null;
}

interface NicheReport {
  createdAt: string;
  nicheIntelligence: {
    qualifiedChannels: number;
    classifiedChannels: number;
    opportunityCandidates: Opportunity[];
    microNicheEvidence?: {
      candidates: {
        language: string;
        phrase: string;
        channelIds: string[];
        distinctTitles: number;
        matureVideos: number;
        medianViews: number | null;
        evidenceScore: number;
        examples: { channelId: string; videoId: string; title: string }[];
      }[];
      repeatedTitleOnly: number;
      singleChannelLeads: number;
      sampledChannels: number;
    };
    crossLanguageResearchLeads: {
      topic: string;
      languages: { language: string; channelIds: string[] }[];
    }[];
  };
  competitorEvidence?: CompetitorReport;
  channelReviewQueue?: {
    total: number;
    groups: {
      action: string;
      count: number;
      rows: {
        id: string;
        name: string | null;
        tier: string;
        language: string;
        priority: number;
        medianViews: number | null;
        blockers: string[];
      }[];
    }[];
  };
  discovery: {
    measuredRuns: number;
    queries: {
      query: string;
      language: string | null;
      budgetRequests: number;
      uniqueRetainedChannels: number;
      qualityPer100BudgetRequests: number | null;
    }[];
  };
}

const reviewActions: Record<string, string> = {
  refresh_snapshot: 'Güncel veri gerekli',
  collect_more: 'Daha fazla olgun video gerekli',
  verify_format: 'Üretim biçimini incele',
  verify_consistency: 'Tek video bağımlılığını incele',
  near_threshold: 'Eşiğe yakın adaylar',
  monitor_performance: 'Performans takibi',
  inspect_duration: 'Video süresi uyumu',
  inspect_other: 'Diğer incelemeler',
};
const topics: Record<string, string> = {
  ancient_history: 'Antik tarih',
  bible_religion: 'İnanç ve din',
  prehistoric_life: 'Tarih öncesi yaşam',
  earth_space: 'Dünya ve uzay',
  engineering: 'Mühendislik',
  business_economics: 'İş ve ekonomi',
  survival_daily_life: 'Hayatta kalma ve gündelik yaşam',
  psychology: 'Psikoloji',
  hypothetical: 'Varsayımsal senaryolar',
  technology_ai: 'Teknoloji ve yapay zekâ',
  geography: 'Coğrafya',
};
const number = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const fmt = (value: number | null) => (value === null ? 'Ölçülmedi' : number.format(value));

export function NicheDashboard() {
  const [data, setData] = useState<NicheReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [language, setLanguage] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`/api/research/niches?refresh=${refresh}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = (await response.json()) as NicheReport;
        if (!controller.signal.aborted) {
          setData(result);
          setError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(String(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [refresh]);

  const candidates = (data?.nicheIntelligence.opportunityCandidates ?? []).filter(
    (row) => language === 'all' || row.language === language,
  );
  const queries = (data?.discovery.queries ?? []).filter(
    (row) => language === 'all' || row.language === language,
  );

  return (
    <main className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-semibold text-lg">Niş araştırması</h1>
          <p className="text-muted">
            Yerel kanal havuzundan kanıt puanları ve ölçülmüş sorgu performansı.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          className="rounded border border-line px-3 py-1.5 hover:text-accent"
          onClick={() => {
            setLoading(true);
            setRefresh((value) => value + 1);
          }}
        >
          Yenile
        </button>
      </div>
      {loading && <p className="text-muted">Rapor yükleniyor.</p>}
      {error && <p className="text-danger">Rapor alınamadı: {error}</p>}
      {data && (
        <div className="space-y-4">
          <p className="text-muted">
            Rapor: {new Date(data.createdAt).toLocaleString('tr-TR')} · Uygun kanal:{' '}
            {data.nicheIntelligence.qualifiedChannels} · Sınıflanan:{' '}
            {data.nicheIntelligence.classifiedChannels} · Ölçülen tarama:{' '}
            {data.discovery.measuredRuns}
          </p>
          <p className="text-muted">
            Puanlar araştırma önceliğidir. Piyasa rekabeti, gelir ve YPP durumu doğrulanmadı.
          </p>
          <label className="flex items-center gap-2">
            Dil
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              className="rounded border border-line bg-surface px-2 py-1"
            >
              <option value="all">Tümü</option>
              {['en', 'es', 'pt', 'de', 'tr'].map((lang) => (
                <option key={lang} value={lang}>
                  {lang.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <h2 className="font-semibold">Niş fırsatları</h2>
          {candidates.length === 0 && <p className="text-muted">Yeterli kanal kanıtı yok.</p>}
          {candidates.map((row) => (
            <article
              key={`${row.topic}:${row.language}`}
              className="rounded border border-line bg-surface p-3"
            >
              <h3 className="font-medium">
                {topics[row.topic] ?? row.topic} · {row.language.toUpperCase()}
                {' · '}
                {row.evidenceScore}/100
              </h3>
              <p>
                {row.channelIds.length} kanal · Medyan izlenme: {fmt(row.medianViews)} · 7 günlük
                ölçümden günlük izlenme artışı: {fmt(row.medianD7ViewsPerDay)}
              </p>
              <p className="text-muted">
                Büyüme ölçüm kapsamı: %{number.format(row.measurementCoverage * 100)}
              </p>
              <details>
                <summary>Kanal bağlantıları</summary>
                {row.channelIds.map((id) => (
                  <a
                    key={id}
                    href={`https://www.youtube.com/channel/${encodeURIComponent(id)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-accent"
                  >
                    {id}
                  </a>
                ))}
              </details>
            </article>
          ))}
          <h2 className="font-semibold">Çok dilli konu adayları</h2>
          {data.nicheIntelligence.crossLanguageResearchLeads.map((row) => (
            <div key={row.topic} className="rounded border border-line p-3">
              {topics[row.topic] ?? row.topic} ·{' '}
              {row.languages
                .map((lang) => `${lang.language}: ${lang.channelIds.length}`)
                .join(' · ')}
            </div>
          ))}
          {data.nicheIntelligence.microNicheEvidence && (
            <section className="space-y-2">
              <h2 className="font-semibold">Mikro niş adayları · farklı başlık kanıtı</h2>
              <p className="text-muted">
                En az iki kanalda ayrı başlıklar. Puan konu araştırma önceliğidir, pazar talebi veya
                bağımsız kanal sahipliği kanıtı değildir.
              </p>
              <p className="text-muted">
                Tek kanallı ipucu: {data.nicheIntelligence.microNicheEvidence.singleChannelLeads}
                {' · '}Tekrarlı başlık:{' '}
                {data.nicheIntelligence.microNicheEvidence.repeatedTitleOnly}
              </p>
              {data.nicheIntelligence.microNicheEvidence.candidates
                .filter((row) => language === 'all' || row.language === language)
                .slice(0, 30)
                .map((row) => (
                  <details
                    key={`${row.language}:${row.phrase}`}
                    className="rounded border border-line p-3"
                  >
                    <summary>
                      {row.phrase} · {row.language} · {row.evidenceScore}/100
                    </summary>
                    <p className="text-muted">
                      {row.channelIds.length} kanal · {row.distinctTitles} farklı başlık ·{' '}
                      {row.matureVideos} video · Medyan: {fmt(row.medianViews)}
                    </p>
                    {row.examples.map((item) => (
                      <a
                        key={item.videoId}
                        className="block text-accent"
                        href={`https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {item.title}
                      </a>
                    ))}
                  </details>
                ))}
            </section>
          )}
          {data.competitorEvidence && <CompetitorPanel report={data.competitorEvidence} />}
          {data.channelReviewQueue && (
            <section className="space-y-2">
              <h2 className="font-semibold">
                Kanal inceleme kuyruğu · {data.channelReviewQueue.total}
              </h2>
              <p className="text-muted">
                Mevcut sınıflandırma değişmez. Her gruptan en fazla 30 öncelikli aday gösterilir.
                Tam liste araştırma dışa aktarımında bulunur.
              </p>
              {data.channelReviewQueue.groups.map((group) => (
                <details key={group.action} className="rounded border border-line p-3">
                  <summary>
                    {reviewActions[group.action] ?? group.action} · {group.count}
                  </summary>
                  {group.rows
                    .filter((row) => language === 'all' || row.language === language)
                    .map((row) => (
                      <div key={row.id} className="border-line border-t py-2">
                        <a
                          href={`https://www.youtube.com/channel/${encodeURIComponent(row.id)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-accent"
                        >
                          {row.name ?? row.id}
                        </a>
                        <p className="text-muted">
                          {row.language} · Öncelik: {row.priority} · Medyan: {fmt(row.medianViews)}
                        </p>
                        <p className="text-muted">{row.blockers.join(' · ')}</p>
                      </div>
                    ))}
                </details>
              ))}
            </section>
          )}
          <h2 className="font-semibold">Sorgu verimliliği</h2>
          {queries.length === 0 && <p className="text-muted">Ölçülmüş sorgu yok.</p>}
          {queries.slice(0, 100).map((row) => (
            <div
              key={JSON.stringify([row.language, row.query])}
              className="rounded border border-line p-2"
            >
              <strong>{row.query}</strong> · {row.language ?? '?'} · {row.budgetRequests} bütçe
              isteği · {row.uniqueRetainedChannels} kanal · 100 istek başına kalite:{' '}
              {fmt(row.qualityPer100BudgetRequests)}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
