import { type EditQueries, type MarketPlanView, MarketPlanViewSchema } from '@hype/shared';
import { useEffect, useState } from 'react';
import { Button, Panel } from '../../components/ui.js';

const languages = ['en', 'es', 'pt', 'de', 'tr'] as const;
type Entry = MarketPlanView['entries'][number];

function NicheEditor({
  entry,
  revision,
  onSaved,
}: {
  entry: Entry;
  revision: string;
  onSaved: (view: MarketPlanView) => void;
}) {
  const [name, setName] = useState(entry.name);
  const [queries, setQueries] = useState(() =>
    Object.fromEntries(languages.map((lang) => [lang, (entry.queries[lang] ?? []).join('\n')])),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const nextQueries = Object.fromEntries(
        languages.map((lang) => [
          lang,
          (queries[lang] ?? '')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
        ]),
      ) as EditQueries;
      const response = await fetch('/api/intelligence/market-plan', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-hype-local-job': '1' },
        body: JSON.stringify({ revision, niche: entry.niche, name, queries: nextQueries }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(String(result.error ?? response.status));
      }
      onSaved(MarketPlanViewSchema.parse(result));
      setMessage('Kaydedildi. Pazar taraması başlatılmadı.');
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  };
  const suggestion = entry.suggestion;
  const inputClass = 'w-full rounded border border-line bg-bg p-2 text-ink';

  return (
    <details className="rounded border border-line p-3">
      <summary className="cursor-pointer">
          {entry.name} {languages.filter((lang) => (entry.queries[lang] ?? []).length > 0).length}/5
        dil
      </summary>
      <div className="mt-3 space-y-3">
        {suggestion && (
          <div className="space-y-2">
            <p className="text-muted">
              AI önerisi: {suggestion.name} ({suggestion.promptVersion})
            </p>
            <Button
              disabled={busy}
              onClick={() => {
                setName(suggestion.name);
                setQueries(
                  Object.fromEntries(
                    languages.map((lang) => [lang, suggestion.queries[lang].join('\n')]),
                  ),
                );
                setMessage('Öneri düzenleyiciye alındı; henüz kaydedilmedi.');
              }}
            >
              Öneriyi düzenleyiciye al
            </Button>
          </div>
        )}
        <label className="block">
          Niş adı
          <input
            className={inputClass}
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          {languages.map((lang) => (
            <label key={lang} className="block">
              {lang.toUpperCase()} · en fazla iki sorgu, her satıra bir tane
              <textarea
                className={inputClass}
                rows={2}
                value={queries[lang] ?? ''}
                onChange={(event) =>
                  setQueries((previous) => ({ ...previous, [lang]: event.target.value }))
                }
              />
            </label>
          ))}
        </div>
        <p className="text-muted">
          İlk sorgu temel pazar örneklemidir. Boş dil araştırma dışı kalır. Değişen sorgular için
          eski raporları yeniden üretmek gerekir.
        </p>
        <Button variant="primary" disabled={busy} onClick={() => void save()}>
          Sorguları onayla ve kaydet
        </Button>
        {message && <p role="status">{message}</p>}
      </div>
    </details>
  );
}

export function MarketPlanPanel({ refresh }: { refresh: number }) {
  const [view, setView] = useState<MarketPlanView | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch(`/api/intelligence/market-plan?refresh=${refresh}&reload=${reload}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Plan unavailable');
        return MarketPlanViewSchema.parse(await response.json());
      })
      .then((result) => {
        if (!controller.signal.aborted) setView(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [refresh, reload]);

  return (
    <Panel title="Pazar sorgusu düzenleyici">
      <div className="space-y-3 p-4">
        <p className="text-muted">
          AI önerilerini incele, düzenle ve onayla. Kaydetmek YouTube isteği başlatmaz. AI işi
          çalışırken kayıt engellenir.
        </p>
        <Button onClick={() => setReload((value) => value + 1)}>Planı yenile</Button>
        {error && (
          <p role="alert" className="text-danger">
            Plan okunamadı. Dosyaları kontrol et.
          </p>
        )}
        {!error && view === null && <p className="text-muted">Plan yükleniyor…</p>}
        {!error && view?.entries.length === 0 && (
          <p className="text-muted">Önce pazar sorgusu öner işini çalıştır.</p>
        )}
        {!error &&
          view?.entries.map((entry) => (
            <NicheEditor
              key={`${entry.niche}:${view.revision}`}
              entry={entry}
              revision={view.revision}
              onSaved={setView}
            />
          ))}
      </div>
    </Panel>
  );
}
