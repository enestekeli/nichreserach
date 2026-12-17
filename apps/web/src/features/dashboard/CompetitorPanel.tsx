import { useState } from 'react';

interface Match {
  videoIds: [string, string];
  metadata: { exact: boolean; near: boolean };
  earlierVideoId: string | null;
  chronologyConflict: boolean;
  thumbnail: { exactBytes: boolean; distance: number } | null;
  frames: { enoughCoverage: boolean; orderedMatches: number; reviewCandidate: boolean } | null;
  audio?: { enoughCoverage: boolean; sharedHashes: number; reviewCandidate: boolean } | null;
}

export interface CompetitorReport {
  sources: { thumbnails: string; frames: string; audio?: string };
  counts: {
    candidatePairs: number;
    thumbnailSupportedPairs: number;
    frameSupportedPairs: number;
    audioSupportedPairs?: number;
  };
  pairs: {
    channelIds: [string, string];
    matches: Match[];
    thumbnailMeasured: number;
    thumbnailCandidates: number;
    frameMeasured: number;
    frameCandidates: number;
    audioMeasured?: number;
    audioCandidates?: number;
  }[];
}

const sourceLabels: Record<string, string> = {
  missing: 'Rapor yok',
  invalid: 'Geçersiz rapor',
  loaded: 'Rapor yüklendi',
};

function channelUrl(id: string) {
  return `https://www.youtube.com/channel/${encodeURIComponent(id)}`;
}

function videoUrl(id: string) {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

export function CompetitorPanel({ report }: { report: CompetitorReport }) {
  const [query, setQuery] = useState('');
  const [onlyVisual, setOnlyVisual] = useState(false);
  const rows = report.pairs.filter(
    (row) =>
      row.channelIds.some((id) => id.toLowerCase().includes(query.trim().toLowerCase())) &&
      (!onlyVisual ||
        row.thumbnailCandidates + row.frameCandidates + (row.audioCandidates ?? 0) > 0),
  );
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Rakip ve benzer içerik adayları</h2>
      <p className="text-muted">
        Kanal çifti: {report.counts.candidatePairs} · Thumbnail:{' '}
        {report.counts.thumbnailSupportedPairs}
        {' · '}Kare: {report.counts.frameSupportedPairs} · Ses:{' '}
        {report.counts.audioSupportedPairs ?? 0}
      </p>
      <p className="text-muted">
        Benzerlik ve yaklaşık yayın sırası, kopyalama veya sahiplik kanıtı değildir.
      </p>
      <div className="flex flex-wrap gap-3">
        <span>Thumbnail: {sourceLabels[report.sources.thumbnails]}</span>
        <span>Kare: {sourceLabels[report.sources.frames]}</span>
        <span>Ses: {sourceLabels[report.sources.audio ?? 'missing']}</span>
      </div>
      <p className="text-muted">
        Bu bölüm dil filtresinden bağımsızdır; en fazla 30 çift gösterilir.
      </p>
      <label className="flex items-center gap-2">
        Kanal ID
        <input
          className="rounded border border-line bg-surface px-2 py-1"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="UC..."
        />
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={onlyVisual}
          onChange={(event) => setOnlyVisual(event.target.checked)}
        />
        Yalnız görsel veya ses desteği olanlar
      </label>
      {rows.length === 0 && <p className="text-muted">Gösterilecek aday yok.</p>}
      {rows.map((row) => (
        <details key={row.channelIds.join(':')} className="rounded border border-line p-3">
          <summary>
            {row.matches.length} video çifti · {row.channelIds.join(' / ')}
          </summary>
          <div className="flex flex-wrap gap-3">
            {row.channelIds.map((id) => (
              <a
                key={id}
                href={channelUrl(id)}
                target="_blank"
                rel="noreferrer"
                className="text-accent"
              >
                {id}
              </a>
            ))}
          </div>
          <p className="text-muted">
            Aday / ölçülen: Thumbnail {row.thumbnailCandidates}/{row.thumbnailMeasured} · Kare{' '}
            {row.frameCandidates}/{row.frameMeasured} · Ses {row.audioCandidates ?? 0}/
            {row.audioMeasured ?? 0}
          </p>
          {row.matches.map((match) => (
            <div key={match.videoIds.join(':')} className="border-line border-t py-2">
              <div className="flex flex-wrap gap-3">
                {match.videoIds.map((id) => (
                  <a
                    key={id}
                    href={videoUrl(id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent"
                  >
                    {id}
                  </a>
                ))}
              </div>
              <p className="text-muted">
                {match.metadata.exact ? 'Tam süre' : 'Yakın süre'} ·{' '}
                {match.chronologyConflict
                  ? 'Çelişkili sıra'
                  : match.earlierVideoId
                    ? `Yaklaşık önce: ${match.earlierVideoId}`
                    : 'Yayın sırası belirsiz'}
              </p>
              <p className="text-muted">
                Thumbnail: {match.thumbnail ? `Mesafe ${match.thumbnail.distance}` : 'Ölçülmedi'}
                {' · '}Kare:{' '}
                {match.frames?.enoughCoverage ? match.frames.orderedMatches : 'Yetersiz ölçüm'}
                {' · '}Ses:{' '}
                {match.audio?.enoughCoverage ? match.audio.sharedHashes : 'Yetersiz ölçüm'}
              </p>
            </div>
          ))}
        </details>
      ))}
    </section>
  );
}
