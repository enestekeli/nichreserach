import {
  type IntelligenceDashboardData,
  IntelligenceDashboardSchema,
  type ResearchRow,
} from '@hype/shared';
import { useEffect, useState } from 'react';
import { Button, Panel } from '../../components/ui.js';
import { LocalJobsPanel } from './LocalJobsPanel.js';
import { MarketPlanPanel } from './MarketPlanPanel.js';

const formatNumber = (value: number | null | undefined) =>
  value == null ? '—' : new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(value);
const formatTime = (value: string | null) =>
  value === null ? 'Bilinmiyor' : new Date(value).toLocaleString('tr-TR');
const statuses = {
  missing: 'Rapor henüz oluşturulmadı.',
  invalid: 'Rapor okunamadı veya biçimi geçersiz. Yeniden üretin.',
  too_large: 'Rapor boyut sınırını aşıyor (16 MB).',
};

function visibleScore(row: ResearchRow, now: number): number | null {
  if (row.score === null || row.blockers.length > 0) return null;
  const weekly = Date.parse(row.weekly?.observedAt ?? '');
  const yearly = Date.parse(row.yearly?.observedAt ?? '');
  const fresh = (time: number) =>
    Number.isFinite(time) && time <= now && now - time <= 72 * 3_600_000;
  return fresh(weekly) && fresh(yearly) && Math.abs(weekly - yearly) <= 24 * 3_600_000
    ? row.score
    : null;
}

export function IntelligenceDashboard() {
  const [data, setData] = useState<IntelligenceDashboardData | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [mode, setMode] = useState<'manual' | 'local'>('manual');
  const [language, setLanguage] = useState('all');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch(`/api/intelligence?refresh=${refresh}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Report request failed');
        return IntelligenceDashboardSchema.parse(await response.json());
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setNow(Date.now());
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
          setData(null);
        }
      });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const research = data?.[mode];
  const rows =
    research?.status === 'ready'
      ? research.data.rows
          .filter((row) => language === 'all' || row.language === language)
          .map((row) => ({ row, currentScore: visibleScore(row, now) }))
          .sort((a, b) => (b.currentScore ?? -1) - (a.currentScore ?? -1))
      : [];

  return (
    <main className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-semibold text-ink text-xl">Niş istihbaratı</h1>
            <p className="text-muted">Yerel raporlar · Canlı tarama arka planda devam eder.</p>
          </div>
          <Button onClick={() => setRefresh((value) => value + 1)}>Raporları yenile</Button>
        </header>
        <LocalJobsPanel onFinished={() => setRefresh((value) => value + 1)} />
        <MarketPlanPanel refresh={refresh} />
        {error && (
          <p role="alert" className="text-danger">
            Raporlar yüklenemedi. Tekrar deneyin.
          </p>
        )}
        {!error && data === null && <p role="status">Raporlar yükleniyor…</p>}
        {data !== null && (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <Panel title="Yerel sınıflandırma">
                <div className="space-y-2 p-4">
                  {data.classifications.status === 'ready' ? (
                    <>
                      <p className="tnum font-semibold text-2xl">
                        {formatNumber(data.classifications.data.cachedChannels)} kanal
                      </p>
                      <p className="text-muted">
                        Önbellek toplamı; güncel kanal havuzunu temsil etmeyebilir.
                      </p>
                      <p className="text-muted">
                        Son analiz: {formatTime(data.classifications.data.lastAnalyzedAt)}
                      </p>
                      {data.classifications.data.categories.map((category) => (
                        <div key={category.name} className="flex justify-between gap-2">
                          <span>{category.name}</span>
                          <span className="tnum">{formatNumber(category.count)}</span>
                        </div>
                      ))}
                    </>
                  ) : (
                    <p className="text-muted">{statuses[data.classifications.status]}</p>
                  )}
                </div>
              </Panel>
              <Panel title="Semantik kümeler">
                <div className="space-y-2 p-4">
                  {data.clusters.status === 'ready' ? (
                    <>
                      <p className="tnum font-semibold text-2xl">
                        {formatNumber(data.clusters.data.clusters.length)} küme
                      </p>
                      <p>
                        {formatNumber(data.clusters.data.sampledChannels)} /{' '}
                        {formatNumber(data.clusters.data.eligibleChannels)} giriş kanalı
                      </p>
                      <p className="text-muted">
                        {data.clusters.data.model} · eşik {data.clusters.data.threshold}
                      </p>
                      <p className="text-muted">
                        Rapor: {formatTime(data.clusters.data.createdAt)}
                      </p>
                      <p className="text-muted">Tek kanallı kümeler de sayıya dahildir.</p>
                    </>
                  ) : (
                    <p className="text-muted">{statuses[data.clusters.status]}</p>
                  )}
                </div>
              </Panel>
            </div>
            <Panel title="Araştırma önceliği">
              <div className="space-y-3 p-4">
                <p className="text-muted">
                  Geçici izlenme performansı puanı; rekabet, gerçek talep veya gelir tahmini
                  değildir.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={mode === 'manual' ? 'primary' : 'ghost'}
                    onClick={() => setMode('manual')}
                  >
                    Manuel kanıt
                  </Button>
                  <Button
                    variant={mode === 'local' ? 'primary' : 'ghost'}
                    onClick={() => setMode('local')}
                  >
                    AI destekli
                  </Button>
                  <select
                    aria-label="Pazar dili"
                    className="rounded border border-line bg-bg p-2"
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                  >
                    <option value="all">Tüm diller</option>
                    {['en', 'es', 'pt', 'de', 'tr'].map((lang) => (
                      <option key={lang} value={lang}>
                        {lang.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>
                {mode === 'local' && (
                  <p className="text-heat-hot">
                    AI kararları başlık temelli ve doğrulukları kalibre edilmemiştir.
                  </p>
                )}
                {research?.status === 'ready' ? (
                  <>
                    <p className="text-muted">
                      Rapor: {formatTime(research.data.createdAt)} ·{' '}
                      {rows.filter((item) => item.currentScore !== null).length} / {rows.length}{' '}
                      puanlanabilir pazar
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <caption className="sr-only">Niş ve dil bazında araştırma önceliği</caption>
                        <thead className="text-muted">
                          <tr>
                            {[
                              'Niş',
                              'Dil',
                              'Puan / 100',
                              'Haftalık izlenme/gün',
                              'Yıllık izlenme/gün',
                              'Kanıt durumu',
                            ].map((heading) => (
                              <th key={heading} scope="col" className="p-2">
                                {heading}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map(({ row, currentScore }) => (
                            <tr
                              key={JSON.stringify([row.niche, row.language])}
                              className="border-line border-t"
                            >
                              <td className="p-2">{row.name}</td>
                              <td className="p-2">{row.language.toUpperCase()}</td>
                              <td className="tnum p-2 font-semibold">
                                {formatNumber(currentScore)}
                              </td>
                              <td className="tnum p-2">
                                {formatNumber(row.weekly?.medianChannelViewsPerDay)}
                              </td>
                              <td className="tnum p-2">
                                {formatNumber(row.yearly?.medianChannelViewsPerDay)}
                              </td>
                              <td className="p-2 text-muted">
                                {row.blockers.length > 0
                                  ? row.blockers.join(', ')
                                  : currentScore === null
                                    ? 'Veri eski veya eksik'
                                    : 'Örneklem hazır'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {rows.length === 0 && (
                      <p className="text-muted">Bu görünümde pazar kaydı yok.</p>
                    )}
                  </>
                ) : research !== undefined ? (
                  <p className="text-muted">{statuses[research.status]}</p>
                ) : null}
              </div>
            </Panel>
            {data.clusters.status === 'ready' && (
              <Panel title="Küme kanıtları — ilk 100 grup">
                <div className="space-y-2 p-4">
                  {data.clusters.data.clusters.slice(0, 100).map((cluster) => (
                    <details key={cluster.id} className="rounded border border-line p-3">
                      <summary className="cursor-pointer">
                        {cluster.channels[0]?.sampleTitles?.[0] ?? cluster.id} ·{' '}
                        {cluster.members.length} kanal
                      </summary>
                      <p className="mt-2 text-muted">
                        {Object.entries(cluster.languages)
                          .map(([lang, count]) => `${lang}: ${count}`)
                          .join(' · ')}
                        {' · '}Min. benzerlik: {formatNumber(cluster.minimumSimilarity)}
                      </p>
                      <p className="mt-2 text-muted">
                        Dil dağılımı video başlıklarına dayanır; ses dili doğrulanmadı.
                      </p>
                      {cluster.networkEvidence &&
                        cluster.networkEvidence.suspectedGroups.length > 0 && (
                          <div className="mt-2 rounded border border-heat-hot/30 p-2">
                            <p className="text-heat-hot">
                              Olası içerik ağı / tekrarlanan içerik: {cluster.members.length} kanal,
                              {cluster.networkEvidence.evidenceGroups} farklı kanıt grubu.
                            </p>
                            <p className="text-muted">
                              Ortak sahiplik doğrulanmadı; bu sayı bağımsız rakip sayısı değildir.
                            </p>
                            {cluster.networkEvidence.suspectedGroups.map((group) => (
                              <p key={group.members.join(',')} className="text-muted">
                                {group.namePrefix ?? 'Ortak başlıklar'}: {group.members.length}{' '}
                                kanal, en az {group.sharedTitleCount} ortak başlık
                              </p>
                            ))}
                          </div>
                        )}
                      {cluster.channels.map((channel) => (
                        <div key={channel.id} className="mt-2 border-line border-t pt-2">
                          <p>
                            {channel.name ?? channel.id} · {channel.language ?? '—'}
                          </p>
                          {[...new Set(channel.sampleTitles ?? [])].map((title) => (
                            <p key={title} className="text-muted">
                              {title}
                            </p>
                          ))}
                        </div>
                      ))}
                    </details>
                  ))}
                </div>
              </Panel>
            )}
          </>
        )}
      </div>
    </main>
  );
}
