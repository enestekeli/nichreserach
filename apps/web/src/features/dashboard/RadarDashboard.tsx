import type { DashboardGrowth, RadarDashboardData } from '@hype/shared';
import { type ReactNode, useEffect, useState } from 'react';

const number = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const fmt = (value: number | null) => (value === null ? '—' : number.format(value));
const labels: Record<string, string> = {
  en: 'İngilizce',
  es: 'İspanyolca',
  pt: 'Portekizce',
  de: 'Almanca',
  tr: 'Türkçe',
  unknown: 'Belirsiz',
};

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded border border-line bg-surface px-4 py-3">
      <div className="text-muted">{label}</div>
      <div className="tnum mt-1 font-semibold text-xl">
        {typeof value === 'number' ? fmt(value) : value}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded border border-line bg-surface p-4">
      <h2 className="mb-3 font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function GrowthTable({ rows }: { rows: DashboardGrowth[] }) {
  if (!rows.length) {
    return <p className="text-muted">Henüz uygun zaman aralığında pozitif izlenme artışı yok.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="text-muted">
          <tr>
            <th className="pb-2">Kanal / video</th>
            <th className="pb-2 text-right">Artış</th>
            <th className="pb-2 text-right">Saat</th>
            <th className="pb-2 text-right">İzlenme/gün</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.channelId} className="border-line border-t">
              <td className="py-2 pr-3">
                <a
                  className="font-medium hover:text-accent"
                  href={`https://www.youtube.com/channel/${row.channelId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {row.name}
                </a>
                <a
                  className="block max-w-[420px] truncate text-muted hover:text-ink"
                  href={`https://www.youtube.com/watch?v=${row.videoId}`}
                  target="_blank"
                  rel="noreferrer"
                  title={row.title}
                >
                  {row.title}
                </a>
                <div className="text-muted text-xs">
                  {new Date(row.measuredAt).toLocaleString('tr-TR')}
                </div>
              </td>
              <td className="tnum text-right text-accent">+{fmt(row.deltaViews)}</td>
              <td className="tnum text-right">{fmt(row.elapsedHours)}</td>
              <td className="tnum text-right">{fmt(row.viewsPerDay)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RadarDashboard() {
  const [data, setData] = useState<RadarDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [window, setWindow] = useState<'h24' | 'd7'>('h24');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch(`/api/radar/dashboard?refresh=${refresh}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = (await response.json()) as RadarDashboardData;
        if (!controller.signal.aborted) {
          setData(result);
          setError(null);
        }
      } catch (error) {
        if (!controller.signal.aborted) setError(String(error));
      } finally {
        loading = false;
      }
    };
    void load();
    const interval = setInterval(() => void load(), 60_000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [refresh]);

  return (
    <main className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-semibold text-lg">Radar özeti</h1>
          <p className="text-muted">
            {data
              ? `Son hesaplama: ${new Date(data.createdAt).toLocaleString('tr-TR')}`
              : 'Veri bekleniyor'}
            {' · 60 saniyede bir yenilenir'}
          </p>
        </div>
        <button
          type="button"
          className="rounded border border-line px-3 py-1.5 hover:text-accent"
          onClick={() => setRefresh((value) => value + 1)}
        >
          Yenile
        </button>
      </div>
      {error && <p className="mb-3 text-danger">Özet alınamadı: {error}</p>}
      {data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Stat label="Benzersiz kanal" value={data.channels} />
            <Stat label="Son 7 gün yeni yakalanan" value={data.new7d} />
            <Stat label="Takip edilen" value={data.tracking.enrolled} />
            <Stat label="Başarılı takip ölçümü" value={data.tracking.measured} />
            <Stat label="24 saat büyüme kanıtı" value={data.tracking.h24} />
            <Stat label="7 gün büyüme kanıtı" value={data.tracking.d7} />
            <Stat label="Ölçüm sırası gelen" value={data.tracking.due} />
            <Stat label="Takip hatası olan" value={data.tracking.failed} />
          </div>
          {!data.tracking.enabled && <p className="text-heat-hot">Takip motoru kapalı.</p>}
          <Section title="Yükselen kanallar · en hızlı ölçülen uzun video">
            <div className="mb-2 flex gap-2">
              {(['h24', 'd7'] as const).map((value) => (
                <button
                  type="button"
                  key={value}
                  onClick={() => setWindow(value)}
                  aria-pressed={window === value}
                  className={`rounded border border-line px-3 py-1 ${window === value ? 'text-accent' : 'text-muted'}`}
                >
                  {value === 'h24' ? '24 saat' : '7 gün'}
                </button>
              ))}
            </div>
            <p className="mb-3 text-muted">
              Kanal toplamı değil; her kanaldan en hızlı artan bir video. Sıralama gerçek ölçüm
              aralığının günlük hızına göre.
            </p>
            <GrowthTable rows={window === 'h24' ? data.rising24h : data.rising7d} />
          </Section>
          {data.momentum && (
            <Section title="Ani yükseliş adayları">
              <p className="mb-3 text-muted">
                İki ayrı günlük ölçüm aralığı; en az 2 kat hız ve günlük 1.000 ek izlenme.
                Kanal toplamı veya gelecek tahmini değildir.
              </p>
              <p className="mb-3">
                Ölçümlü kanal: {fmt(data.momentum.measuredChannels)} · Aday:{' '}
                {fmt(data.momentum.breakoutChannels)}
              </p>
              {data.momentum.breakouts.length === 0 && (
                <p className="text-muted">Henüz ölçülmüş ani yükseliş adayı yok.</p>
              )}
              {data.momentum.breakouts.map((row) => (
                <div key={row.channelId} className="border-line border-t py-2">
                  <a
                    className="font-medium hover:text-accent"
                    href={`https://www.youtube.com/watch?v=${encodeURIComponent(row.videoId)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {row.name} · {row.title}
                  </a>
                  <p className="text-muted">
                    {fmt(row.previousViewsPerDay)} → {fmt(row.recentViewsPerDay)} izlenme/gün
                    {' · '}
                    {fmt(row.ratio)} kat ·{' '}
                    {new Date(row.measuredAt).toLocaleString('tr-TR')}
                  </p>
                </div>
              ))}
            </Section>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Başlık dili dağılımı">
              <p className="mb-3 text-muted">
                Başlık tahmini; ses dili veya izleyici ülkesi değil.
              </p>
              {data.languages.map((row) => (
                <div key={row.language} className="mb-2">
                  <div className="flex justify-between">
                    <span>{labels[row.language] ?? row.language}</span>
                    <span className="tnum">{fmt(row.channels)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded bg-line">
                    <div
                      className="h-full rounded bg-accent/70"
                      style={{ width: `${(row.channels * 100) / Math.max(1, data.channels)}%` }}
                    />
                  </div>
                </div>
              ))}
            </Section>
            <Section title="Veri kalitesi">
              {(
                [
                  ['Eksik snapshot', data.quality.missingSnapshots],
                  ['72 saati geçmiş snapshot', data.quality.staleSnapshots],
                  ['Az olgun video', data.quality.smallSamples],
                  ['Tek videoya bağımlı', data.quality.singleVideoDominance],
                  ['Format dışı başlıklar', data.quality.repeatedOffFormat],
                  ['Olası içerik tekrar çifti', data.quality.possibleRepeatPairs],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between border-line border-b py-2">
                  <span className="text-muted">{label}</span>
                  <span className="tnum">{fmt(value)}</span>
                </div>
              ))}
            </Section>
          </div>
          <Section title="Araştırma uygunluğu">
            <p className="mb-3 text-muted">
              Başlık ve performans ön elemesi; faceless üretim doğrulaması değil.
            </p>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
              {Object.entries(data.researchFit ?? {}).map(([tier, count]) => (
                <Stat key={tier} label={tier} value={count} />
              ))}
            </div>
          </Section>
          {data.niches && (
            <Section title="Niş haritası · çok dilli kapsama">
              <p className="mb-3 text-muted">
                {data.niches.classifiedChannels}/{data.niches.qualifiedChannels} adayda tekrarlanan
                konu kanıtı.
                {data.niches.similarChannelCount} başlık benzerliği çifti; sahiplik kanıtı değil.
                Boş dil alanları yalnız radarın veri açığıdır.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="text-muted">
                    <tr>
                      <th>Konu</th>
                      <th>Kanal</th>
                      <th>Dil dağılımı</th>
                      <th>Keşif adayı diller</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.niches.topicGroups.map((group) => (
                      <tr key={group.topic} className="border-line border-t">
                        <td className="py-2 pr-3">{group.topic}</td>
                        <td>{fmt(group.channels)}</td>
                        <td>
                          {group.languages
                            .map((lang) => `${lang.language}: ${lang.channels}`)
                            .join(' · ')}
                        </td>
                        <td>{group.exploreLanguages.join(', ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3 className="mt-4 mb-2 font-medium">Tekrarlanan mikro niş ifadeleri</h3>
              {data.niches.microNiches.map((item) => (
                <div
                  key={JSON.stringify([item.language, item.phrase])}
                  className="flex justify-between border-line border-b py-2"
                >
                  <span>
                    {item.phrase} · {item.language}
                  </span>
                  <span>{fmt(item.channelIds.length)} kanal</span>
                </div>
              ))}
            </Section>
          )}
          <Section title="Sorgu performansı">
            <p className="mb-3 text-muted">
              Ölçülen otomatik tur: {fmt(data.discovery.measuredRuns)} · En fazla 50 sorgu · Bütçe
              isteği gerçek HTTP çağrısı sayısıyla birebir olmayabilir.
            </p>
            {!data.discovery.queries.length ? (
              <p className="text-muted">Henüz ölçülmüş otomatik keşif turu yok.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="text-muted">
                    <tr>
                      <th>Sorgu</th>
                      <th>Dil</th>
                      <th className="text-right">Arama</th>
                      <th className="text-right">İstek</th>
                      <th className="text-right">Kanal</th>
                      <th className="text-right">Kanal/100 istek</th>
                      <th className="text-right">Kalite/100 istek</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.discovery.queries.map((row) => (
                      <tr
                        key={JSON.stringify([row.language, row.query])}
                        className="border-line border-t"
                      >
                        <td className="py-2 pr-2">{row.query}</td>
                        <td>{row.language ?? '—'}</td>
                        <td className="tnum text-right">{fmt(row.searches)}</td>
                        <td className="tnum text-right">{fmt(row.budgetRequests)}</td>
                        <td className="tnum text-right">{fmt(row.uniqueRetainedChannels)}</td>
                        <td className="tnum text-right">{fmt(row.channelsPer100BudgetRequests)}</td>
                        <td className="tnum text-right">
                          {fmt(row.qualityPer100BudgetRequests ?? null)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          <Section title="Son yakalanan kanallar · ilk saklanan kayıt">
            {data.recent.length === 0 && <p className="text-muted">Henüz kanal yok.</p>}
            {data.recent.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap justify-between gap-2 border-line border-b py-2"
              >
                <a
                  href={`https://www.youtube.com/channel/${row.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-accent"
                >
                  {row.name}
                </a>
                <span className="text-muted">
                  {new Date(row.firstCapturedAt).toLocaleString('tr-TR')} · medyan{' '}
                  {fmt(row.medianViews)}
                </span>
              </div>
            ))}
          </Section>
        </div>
      )}
    </main>
  );
}
