import { useEffect, useState } from 'react';

type Stage = 'scripts' | 'semantic' | 'media-review' | 'benchmark';
type State = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';
interface Job {
  id: string;
  kind: Stage;
  state: State;
  attempts: number;
  dependsOn: string | null;
  dueAt: number;
  error: string | null;
}
interface QueueStatus {
  jobs: Job[];
  owner: { stage: string; pid: number; acquiredAt: number } | null;
}
const stages: Record<Stage, string> = {
  scripts: 'Senaryo',
  semantic: 'Ollama',
  'media-review': 'Birleşik analiz',
  benchmark: 'Benchmark',
};
const states: Record<State, string> = {
  pending: 'Bekliyor',
  running: 'Çalışıyor',
  succeeded: 'Tamamlandı',
  failed: 'Başarısız',
  cancelled: 'İptal',
};

export function ResearchJobs() {
  const [data, setData] = useState<QueueStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch(`/api/research/jobs?revision=${revision}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = (await response.json()) as QueueStatus;
        if (!controller.signal.aborted) {
          setData(result);
          setError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(String(err));
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [revision]);

  async function submit(body: object) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/research/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hype-Local-Command': '1' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        throw new Error(result.error ?? `HTTP ${response.status}`);
      }
      setRevision((value) => value + 1);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  const buttonClass =
    'rounded border border-line px-3 py-1.5 hover:text-accent disabled:opacity-50';
  return (
    <section className="rounded border border-line bg-surface p-4">
      <h2 className="mb-2 font-semibold">Araştırma görevleri</h2>
      <p className="mb-2 text-muted">
        İşçi komutu: pnpm monetization:queue watch. Kuyruğa eklemek işçiyi başlatmaz.
      </p>
      <div className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={() => void submit({ action: 'pipeline' })}
        >
          Çevrimdışı analiz hattı
        </button>
        {Object.entries(stages).map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => void submit({ action: 'enqueue', kind })}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p className="text-danger">{error}</p>}
      {data && (
        <>
          <p className="mb-2 text-muted">
            {data.owner
              ? `Aktif işlem: ${data.owner.stage} (PID ${data.owner.pid})`
              : 'Aktif işlem yok'}
          </p>
          <div className="space-y-2">
            {data.jobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center gap-2 border-line border-t py-2"
              >
                <span className="flex-1">
                  {stages[job.kind]} · {states[job.state]} · {job.attempts}/3
                  {job.error && <span className="block text-muted text-xs">{job.error}</span>}
                </span>
                {(job.state === 'pending' || job.state === 'failed') && (
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy}
                    onClick={() =>
                      void submit({
                        action: job.state === 'failed' ? 'retry' : 'cancel',
                        id: job.id,
                      })
                    }
                  >
                    {job.state === 'failed' ? 'Tekrar dene' : 'İşi ve bağlı işleri iptal et'}
                  </button>
                )}
                {job.state === 'failed' && (
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy}
                    onClick={() => void submit({ action: 'cancel', id: job.id })}
                  >
                    İşi ve bağlı işleri iptal et
                  </button>
                )}
              </div>
            ))}
            {!data.jobs.length && <p className="text-muted">Kuyruk boş.</p>}
          </div>
        </>
      )}
    </section>
  );
}
