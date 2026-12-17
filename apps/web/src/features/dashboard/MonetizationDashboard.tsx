import { useEffect, useState } from 'react';
import { ResearchJobs } from './ResearchJobs.js';

interface ResearchStatus {
  createdAt: string;
  counts: Record<string, number>;
  cases: {
    caseId: string;
    channelName: string;
    channelId: string | null;
    niche: string;
    outcome: string;
    sources: string[];
  }[];
  sourceReview?: {
    counts: Record<string, number>;
    rows: {
      caseId: string;
      event: string;
      eventDate: string;
      sourceUrl: string;
      state: string;
    }[];
  };
  readiness?: {
    cases: {
      caseId: string;
      blockers: string[];
      sourceCount: number;
      authorizedBefore: number;
      authorizedAfter: number;
      matchedControls: number;
      controlChannels: number;
      matchedAfter: number;
    }[];
    counts: { comparableCases: number; unresolvedCases: number };
  };
  reports: {
    id: string;
    title: string;
    state: 'loaded' | 'missing' | 'invalid';
    createdAt: string | null;
  }[];
  caveat: string;
}
const labels: Record<string, string> = {
  cases: 'Vaka',
  events: 'Olay',
  linkedCases: 'Kanal kimliği eşleşen',
  videoCandidates: 'Video adayı',
  authorizedVideos: 'İzinli video',
  controlCandidates: 'Kontrol adayı',
  plannedPairs: 'Planlanan çift',
  invalidInputs: 'Hatalı kayıt',
};
const blockerLabels: Record<string, string> = {
  unresolved_identity: 'Kanal kimliği eksik veya çelişkili',
  ambiguous_timeline: 'Yaptırım tarihi eksik veya çelişkili',
  secondary_only: 'Yalnız ikincil kaynak',
  unknown_niche: 'Niş belirsiz',
  no_authorized_before: 'İzinli yaptırım öncesi video yok',
  no_matched_control: 'Uygun kontrol videosu yok',
  single_control_channel: 'Tek kontrol kanalı',
  no_authorized_after: 'İzinli dönüş sonrası video yok',
  no_matched_after: 'Eşleştirilmiş dönüş sonrası video yok',
};
const sourceStates: Record<string, string> = {
  pending: 'İnceleme bekliyor',
  supported: 'Kaynak iddiayı destekliyor (inceleme kaydı)',
  contradicted: 'Kaynakla çelişiyor',
  unavailable: 'Kaynağa erişilemedi',
  inconclusive: 'Kaynak yetersiz',
  conflicting: 'İncelemeler çelişkili',
};
const outcomes: Record<string, string> = {
  reported_restored: 'Geri açıldığı bildirildi',
  reported_suspended: 'Yaptırım bildirildi',
  unknown: 'Belirsiz',
};
const states = {
  loaded: 'Rapor mevcut',
  missing: 'Henüz üretilmedi',
  invalid: 'Geçersiz rapor',
};

export function MonetizationDashboard() {
  const [data, setData] = useState<ResearchStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`/api/research/monetization?refresh=${refresh}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = (await response.json()) as ResearchStatus;
        if (!controller.signal.aborted) {
          setData(result);
          setError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(String(err));
      }
    };
    void load();
    return () => controller.abort();
  }, [refresh]);

  return (
    <main className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-semibold text-lg">Monetizasyon araştırması</h1>
          <p className="text-muted">
            Vaka arşivi, karşılaştırma kapsamı ve yerel analiz raporları.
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
      {error && <p className="mb-3 text-danger">Araştırma özeti alınamadı: {error}</p>}
      {!data && !error && <p className="text-muted">Veri bekleniyor.</p>}
      <ResearchJobs />
      {data && (
        <div className="space-y-4">
          <p className="text-muted">{data.caveat}</p>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {Object.entries(data.counts).map(([key, value]) => (
              <div key={key} className="rounded border border-line bg-surface p-3">
                <div className="text-muted">{labels[key] ?? key}</div>
                <div className="tnum font-semibold text-xl">{value.toLocaleString('tr-TR')}</div>
              </div>
            ))}
          </div>
          <section className="rounded border border-line bg-surface p-4">
            <h2 className="mb-3 font-semibold">Vaka arşivi</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="text-muted">
                  <tr>
                    <th>Kanal</th>
                    <th>Niş</th>
                    <th>Bildirilen sonuç</th>
                    <th>Kaynak</th>
                  </tr>
                </thead>
                <tbody>
                  {data.cases.map((item) => (
                    <tr key={item.caseId} className="border-line border-t">
                      <td className="py-2 pr-3">
                        {item.channelId ? (
                          <a
                            href={`https://www.youtube.com/channel/${item.channelId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:text-accent"
                          >
                            {item.channelName}
                          </a>
                        ) : (
                          <span>{item.channelName} · Kimlik bekliyor</span>
                        )}
                      </td>
                      <td>{item.niche}</td>
                      <td>{outcomes[item.outcome] ?? item.outcome}</td>
                      <td>
                        {item.sources.map((source, index) => (
                          <a
                            key={source}
                            href={source}
                            target="_blank"
                            rel="noreferrer"
                            className="mr-2 text-accent"
                          >
                            {index + 1}
                          </a>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {data.sourceReview && (
            <section className="rounded border border-line bg-surface p-4">
              <h2 className="mb-3 font-semibold">Kaynak inceleme kuyruğu</h2>
              <p className="text-muted">
                Kaynak incelemesi bağımsız yaptırım doğrulaması değildir.
              </p>
              {data.sourceReview.rows.map((row) => (
                <div
                  key={JSON.stringify([row.caseId, row.event, row.eventDate, row.sourceUrl])}
                  className="border-line border-t py-2"
                >
                  <a href={row.sourceUrl} target="_blank" rel="noreferrer" className="text-accent">
                    {row.caseId} · {row.eventDate} · {row.event}
                  </a>
                  <p className="text-muted">{sourceStates[row.state] ?? row.state}</p>
                </div>
              ))}
            </section>
          )}
          {data.readiness && (
            <section className="rounded border border-line bg-surface p-4">
              <h2 className="mb-3 font-semibold">Vaka kanıtı ve karşılaştırma hazırlığı</h2>
              <p className="text-muted">
                Kontrol eşleşmesi bulunan hazır vaka: {data.readiness.counts.comparableCases}
                {' · '}Kimliği belirsiz: {data.readiness.counts.unresolvedCases}
              </p>
              <p className="text-muted">Hazırlık, yaptırım veya güncel YPP doğrulaması değildir.</p>
              {data.readiness.cases.map((row) => (
                <div key={row.caseId} className="border-line border-t py-2">
                  <strong>
                    {data.cases.find((item) => item.caseId === row.caseId)?.channelName}
                  </strong>
                  <p>
                    Kaynak: {row.sourceCount} · Önce: {row.authorizedBefore} · Sonra:{' '}
                    {row.authorizedAfter} · Kontrol: {row.matchedControls} / {row.controlChannels}{' '}
                    kanal
                  </p>
                  <p className="text-muted">
                    {row.blockers.map((code) => blockerLabels[code] ?? code).join(' · ') ||
                      'Temel karşılaştırma koşulları mevcut'}
                  </p>
                </div>
              ))}
            </section>
          )}
          <section className="rounded border border-line bg-surface p-4">
            <h2 className="mb-3 font-semibold">Araştırma raporları</h2>
            {data.reports.map((report) => (
              <div
                key={report.id}
                className="flex flex-wrap items-center justify-between gap-2 border-line border-t py-2"
              >
                <div>
                  <div>{report.title}</div>
                  <div className="text-muted text-xs">
                    {states[report.state]}
                    {report.createdAt && ` · ${new Date(report.createdAt).toLocaleString('tr-TR')}`}
                  </div>
                </div>
                {report.state === 'loaded' && (
                  <a
                    className="text-accent"
                    href={`/api/research/monetization/report/${report.id}`}
                    download={`${report.id}.json`}
                  >
                    JSON indir
                  </a>
                )}
              </div>
            ))}
          </section>
        </div>
      )}
    </main>
  );
}
