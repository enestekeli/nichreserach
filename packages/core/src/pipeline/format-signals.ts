import type { RawVideoCard } from '@hype/shared';
import { normalizeTopicText } from './topic.js';

// Explicit title evidence only; a title cannot establish how the video was made.
const PATTERNS = {
  gameplay:
    /\b(gameplay|walkthrough|lets play|roblox gameplay|minecraft gameplay|jugando a|jogando|oyun oynuyorum)\b/,
  episodic:
    /\b(full episode|full movie|episodio completo|capitulo completo|filme completo|bolum izle|tek parca film|ganze folge|kompletter film|pelicula completa|tam bolum)\b/,
  music:
    /\b(official music video|official lyric video|karaoke|letra oficial|sarki sozleri|musikvideo)\b/,
  footage:
    /\b(dashcam footage|bodycam footage|full match replay|raw footage|uncut footage|mac ozeti|partido completo)\b/,
  podcast:
    /\b(full podcast|podcast episode|podcast completo|episodio de podcast|podcast folge|podcast bolumu)\b/,
  compilation:
    /\b(greatest hits|mejores canciones|grandes exitos|melhores musicas|musicas romanticas|schlager mix|sarki derlemesi)\b/,
  personal:
    /\b(daily vlog|travel vlog|day in my life|get ready with me|mein alltag|un dia conmigo|gunluk vlog|reise vlog|vlog de viagem|vlog de viaje)\b/,
} as const;

export function titleFormatSignals(title: string): (keyof typeof PATTERNS)[] {
  const normalized = normalizeTopicText(title);
  return (Object.keys(PATTERNS) as (keyof typeof PATTERNS)[]).filter((key) =>
    PATTERNS[key].test(normalized),
  );
}

export function summarizeFormat(uploads: readonly RawVideoCard[]) {
  const videos = uploads.filter((video) => video.kind === 'video');
  const counts: Partial<Record<keyof typeof PATTERNS, number>> = {};
  let flagged = 0;
  for (const video of videos) {
    const signals = titleFormatSignals(video.title);
    if (signals.length > 0) flagged += 1;
    for (const signal of signals) counts[signal] = (counts[signal] ?? 0) + 1;
  }
  return {
    sampled: videos.length,
    flagged,
    share: videos.length ? flagged / videos.length : null,
    counts,
    repeatedOffFormat: videos.length >= 4 && flagged / videos.length >= 0.6,
  };
}

/** Prefer long-form seeds with no explicit off-format marker; never infer audio or facelessness. */
export function discoveryFormatPriority(card: RawVideoCard): number {
  const duration = card.durationSec ?? 0;
  const length = duration >= 1200 && duration <= 2400 ? 2 : duration >= 480 ? 1 : 0;
  return length - (titleFormatSignals(card.title).length > 0 ? 3 : 0);
}
