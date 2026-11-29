import type { TranscriptSegment } from '@hype/db';

const STOP = new Set([
  'the',
  'a',
  'an',
  'of',
  'in',
  'on',
  'to',
  'and',
  'is',
  'it',
  'you',
  'your',
  'de',
  'la',
  'el',
  'en',
  'y',
  'que',
  'do',
  'da',
  'o',
  'a',
  'e',
  'der',
  'die',
  'das',
  'und',
  'von',
  'bir',
  've',
  'ile',
  'bu',
]);

function tokens(value: string): string[] {
  return (
    value
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((token) => token.length >= 2 && !STOP.has(token));
}

export function titleSignals(title: string) {
  return {
    characters: [...title].length,
    whitespaceWords: title.trim().split(/\s+/u).filter(Boolean).length,
    questionMark: /[?？¿]/u.test(title),
    digit: /\p{N}/u.test(title),
    exclamation: /[!！]/u.test(title),
    uppercaseWords: (title.match(/\b[A-Z]{2,}\b/g) ?? []).length,
  };
}

/** Exact lexical overlap only; not semantic alignment or spoken word timing. */
export function titleHookSignals(title: string, cues: readonly TranscriptSegment[]) {
  const terms = [...new Set(tokens(title))];
  return [15, 30, 60].map((seconds) => {
    const window = cues.filter((cue) => cue.startMs < seconds * 1000);
    const spoken = new Set(window.flatMap((cue) => tokens(cue.text)));
    const matches = terms.filter((term) => spoken.has(term)).length;
    return {
      seconds,
      titleTerms: terms.length,
      matchedTerms: matches,
      overlap: terms.length && window.length ? matches / terms.length : null,
    };
  });
}

export interface PackagingSample {
  videoId: string;
  url: string;
  title: string;
  thumbnailUrl: string | null;
  roles: readonly string[];
  lifetimeAverageViewsPerDay: number;
}

export function packagingPairs(videos: readonly PackagingSample[]) {
  const high = videos.filter((video) => video.roles.some((role) => /^high_[12]$/.test(role)));
  const low = videos.filter((video) => video.roles.includes('low'));
  return high.flatMap((winner) =>
    low
      .filter((loser) => loser.videoId !== winner.videoId)
      .map((loser) => ({
        highVideoId: winner.videoId,
        lowVideoId: loser.videoId,
        lifetimeDailyViewRatio:
          loser.lifetimeAverageViewsPerDay > 0
            ? winner.lifetimeAverageViewsPerDay / loser.lifetimeAverageViewsPerDay
            : null,
        bothThumbnailUrlsAvailable: Boolean(winner.thumbnailUrl && loser.thumbnailUrl),
      })),
  );
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char] ?? char,
  );
}

function thumbnailUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)ytimg\.com$/u.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

/** Local contact sheet. Images load only when opened in a browser. */
export function buildPackagingGallery(
  channels: readonly { id: string; name: string | null; videos: readonly PackagingSample[] }[],
) {
  const sections = channels.map((channel) => {
    const cards = channel.videos.map((video) => {
      const thumbnail = thumbnailUrl(video.thumbnailUrl);
      return `<article>
        ${thumbnail ? `<img loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(thumbnail)}" alt="Thumbnail">` : '<div class="missing">Kapak bağlantısı yok</div>'}
        <div class="meta">${escapeHtml(video.roles.join(' / '))} · ${Math.round(video.lifetimeAverageViewsPerDay).toLocaleString('tr-TR')} izlenme/gün (ömür ort.)</div>
        <a href="https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}">${escapeHtml(video.title)}</a>
        <small>${escapeHtml(video.videoId)}</small></article>`;
    });
    return `<section><h2>${escapeHtml(channel.name ?? channel.id)}</h2><div class="grid">${cards.join('')}</div></section>`;
  });
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Radar · Başlık ve kapak</title>
  <style>
    body{font:15px system-ui;background:#10141b;color:#e6edf3;margin:24px}
    h1{font-size:24px} h2{font-size:18px} p,small,.meta{color:#aeb9c9}
    section{margin:24px 0;border-top:1px solid #303845}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
    article{border:1px solid #303845;padding:10px;border-radius:8px;background:#181e27}
    img,.missing{width:100%;aspect-ratio:16/9;object-fit:contain;background:#090c12}
    .missing{display:grid;place-items:center}a{color:#e6edf3;display:block;margin:6px 0}small{display:block}
  </style><h1>Başlık ve thumbnail karşılaştırması</h1>
  <p>Kapaklar açılışta uzak URL'den yüklenir ve yakalama tarihindeki görseli garanti etmez. İzlenme/gün anlık büyüme veya CTR değildir.</p>
  ${sections.join('')}</html>`;
}
