import {
  type LocalJobKind,
  LocalJobStatusSchema,
  ScheduleStatusSchema,
} from '@hype/shared';
import { useEffect, useRef, useState } from 'react';
import { Button, Panel } from '../../components/ui.js';

const actions: { kind: LocalJobKind; label: string }[] = [
  { kind: 'pipeline', label: 'Yerel analiz akışı' },
  { kind: 'classify', label: '25 kanal sınıflandır' },
  { kind: 'cluster', label: 'Nişleri kümele' },
  { kind: 'draft', label: 'Pazar sorgusu öner' },
  { kind: 'score', label: 'AI raporunu puanla' },
  { kind: 'review', label: 'Pazar sonuçlarını incele ve puanla' },
  { kind: 'probe', label: 'Pazar örnekle (radar boşta)' },
];

export function LocalJobsPanel({ onFinished }: { onFinished: () => void }) {
  const [status, setStatus] = useState<ReturnType<typeof LocalJobStatusSchema.parse> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finishRef = useRef(onFinished);
  const lastFinished = useRef<string | null>(null);
  useEffect(() => {
    finishRef.current = onFinished;
  }, [onFinished]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch('/api/intelligence/jobs', {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('İş durumu alınamadı');
        const next = LocalJobStatusSchema.parse(await response.json());
        if (controller.signal.aborted) return;
        setStatus(next);
        if (next.job?.endedAt && lastFinished.current !== next.job.id) {
          lastFinished.current = next.job.id;
          finishRef.current();
        }
      } catch {
        if (!controller.signal.aborted) setStatus(null);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 1500);
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  const command = async (kind: LocalJobKind | 'cancel') => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        kind === 'cancel' ? '/api/intelligence/jobs/cancel' : '/api/intelligence/jobs',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-hype-local-job': '1' },
          body: JSON.stringify(kind === 'cancel' ? {} : { kind }),
        },
      );
      if (!response.ok) {
        const result = await response.json();
        if (result.error === 'radar_active') throw new Error('Önce radarın boşta olması gerekir.');
        throw new Error(`İşlem reddedildi (HTTP ${response.status})`);
      }
      const next = LocalJobStatusSchema.parse({ enabled: true, job: await response.json() });
      setStatus((previous) => ({ ...next, schedule: previous?.schedule ?? null }));
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };
  const toggleSchedule = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/intelligence/schedule', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-hype-local-job': '1' },
        body: JSON.stringify({ enabled }),
      });
      if (!response.ok) throw new Error('Zamanlayıcı değiştirilemedi');
      const schedule = ScheduleStatusSchema.parse(await response.json());
      setStatus((previous) => (previous ? { ...previous, schedule } : previous));
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };
  const job = status?.job;
  const active = job?.state === 'running' || job?.state === 'cancelling';

  return (
    <Panel title="Yerel AI işleri">
      <div className="space-y-3 p-4">
        <p className="text-muted">
          Aynı anda bir iş. Akış: girdi, 25 kanal, 1000 kanala kadar küme, pazar planı ve 3 sorgu
          önerisi. Pazar örneklemesi ayrı, manuel bir iştir; yalnızca radar boşta çalışır.
        </p>
        <div className="flex flex-wrap gap-2">
          {actions.map(({ kind, label }) => (
            <Button
              key={kind}
              disabled={!status?.enabled || active || busy}
              onClick={() => void command(kind)}
            >
              {label}
            </Button>
          ))}
          <Button
            variant="danger"
            disabled={job?.state !== 'running' || busy}
            onClick={() => void command('cancel')}
          >
            İptal et
          </Button>
        </div>
        {status?.schedule && (
          <div className="space-y-2 rounded border border-line p-3">
            <p className="font-semibold">Otomatik yerel analiz</p>
            <p className="text-muted">
              {status.schedule.enabled ? 'Açık' : 'Kapalı'} · {status.schedule.intervalMinutes} dk
              aralık. Yalnızca yerel analiz; YouTube pazar örneklemesi manuel kalır.
            </p>
            <p className="text-muted">
              Sonraki iş:{' '}
              {status.schedule.nextRunAt
                ? new Date(status.schedule.nextRunAt).toLocaleString('tr-TR')
                : '—'}
            </p>
            <Button
              disabled={busy}
              onClick={() => void toggleSchedule(!status.schedule?.enabled)}
            >
              {status.schedule.enabled ? 'Otomatik analizi kapat' : 'Otomatik analizi aç'}
            </Button>
            <p className="text-muted">
              Kapatmak yeni işleri engeller; çalışan işi ayrıca iptal edebilirsin.
              Sunucu yeniden başlarsa otomasyon kapalı başlar.
            </p>
          </div>
        )}
        {status === null && <p className="text-muted">İş durumu bekleniyor veya bağlantı yok.</p>}
        {status?.enabled === false && <p className="text-muted">Yerel işler bu sunucuda kapalı.</p>}
        {error !== null && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        {job && (
          <div className="space-y-2">
            <p className="tnum">
              {job.state} · {job.completedSteps}/{job.steps.length} adım
              {job.currentStep ? ` · ${job.currentStep}` : ''}
            </p>
            <progress className="w-full" value={job.completedSteps} max={job.steps.length} />
            {job.error && <p className="text-danger">{job.error}</p>}
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-bg p-2 text-xs text-muted">
              {job.log.join('\n')}
            </pre>
          </div>
        )}
      </div>
    </Panel>
  );
}
