import type { TranscriptSegment } from '@hype/db';

export interface SemanticSample {
  channelId: string;
  videoId: string;
  language: string;
  durationSec: number;
  cues: readonly TranscriptSegment[];
}

export interface SemanticWindow {
  key: string;
  startSec: number;
  endSec: number;
  text: string;
}

const MIN_WORDS = 20;

/** Fixed opening windows and eight relative body windows; no guessed word timestamps. */
export function semanticWindows(sample: SemanticSample): SemanticWindow[] {
  if (
    !Number.isFinite(sample.durationSec) ||
    sample.durationSec < 480 ||
    sample.durationSec > 3600
  ) {
    return [];
  }
  const ranges = [
    { key: 'hook30', startSec: 0, endSec: 30 },
    { key: 'hook60', startSec: 0, endSec: 60 },
  ];
  const body = sample.durationSec - 120;
  for (let i = 0; i < 8; i++) {
    const startSec = 120 + (body * i) / 8;
    ranges.push({
      key: `body${i}`,
      startSec,
      endSec: Math.min(startSec + 60, 120 + (body * (i + 1)) / 8),
    });
  }
  const cues = [...sample.cues].sort((a, b) => a.startMs - b.startMs);
  return ranges.flatMap((range) => {
    const texts = cues
      .filter(
        (cue) =>
          cue.startMs >= range.startSec * 1000 &&
          cue.endMs <= range.endSec * 1000 &&
          cue.endMs >= cue.startMs,
      )
      .map((cue) => cue.text.trim())
      .filter(Boolean);
    const text = texts.join(' ');
    if ((text.match(/[\p{L}\p{N}]+/gu) ?? []).length < MIN_WORDS || text.length > 12_000) {
      return [];
    }
    return [{ ...range, text }];
  });
}

export function unitVector(input: unknown): number[] {
  if (
    !Array.isArray(input) ||
    input.length === 0 ||
    input.length > 8192 ||
    !input.every((value: unknown) => typeof value === 'number' && Number.isFinite(value))
  ) {
    throw new Error('Invalid embedding vector');
  }
  const norm = Math.hypot(...input);
  if (!Number.isFinite(norm) || norm <= 0) throw new Error('Invalid embedding norm');
  return input.map((value: number) => value / norm);
}

export interface EmbeddedWindow {
  key: string;
  startSec: number;
  endSec: number;
  vector: number[];
}

export interface EmbeddedSample {
  channelId: string;
  videoId: string;
  language: string;
  windows: EmbeddedWindow[];
}

export async function embedSample(
  sample: SemanticSample,
  embed: (texts: string[]) => Promise<unknown>,
): Promise<EmbeddedSample> {
  const windows = semanticWindows(sample);
  const result = windows.length ? await embed(windows.map((w) => w.text)) : [];
  if (!Array.isArray(result) || result.length !== windows.length) {
    throw new Error('Embedding count does not match input windows');
  }
  const embedded = windows.map(({ key, startSec, endSec }, i) => ({
    key,
    startSec,
    endSec,
    vector: unitVector(result[i]),
  }));
  if (new Set(embedded.map((w) => w.vector.length)).size > 1) {
    throw new Error('Embedding dimensions differ');
  }
  return {
    channelId: sample.channelId,
    videoId: sample.videoId,
    language: sample.language,
    windows: embedded,
  };
}

function cosine(a: readonly number[], b: readonly number[]) {
  if (a.length !== b.length) throw new Error('Embedding dimensions differ');
  return Math.max(
    -1,
    Math.min(
      1,
      a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0),
    ),
  );
}

/** Similarity is descriptive; neither copying nor policy risk is inferred. */
export function compareSemanticSamples(samples: readonly EmbeddedSample[]) {
  const pairs = [];
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const a = samples[i];
      const b = samples[j];
      if (!a || !b || a.videoId === b.videoId) continue;
      const right = new Map(b.windows.map((w) => [w.key, w]));
      const windows = a.windows.flatMap((w) => {
        const other = right.get(w.key);
        if (!other) return [];
        return [
          {
            key: w.key,
            leftRange: [w.startSec, w.endSec],
            rightRange: [other.startSec, other.endSec],
            cosine: cosine(w.vector, other.vector),
          },
        ];
      });
      if (!windows.length) continue;
      const body = windows.filter((w) => w.key.startsWith('body'));
      pairs.push({
        left: { channelId: a.channelId, videoId: a.videoId, language: a.language },
        right: { channelId: b.channelId, videoId: b.videoId, language: b.language },
        sameChannel: a.channelId === b.channelId,
        crossLanguage:
          a.language.toLowerCase().split('-')[0] !== b.language.toLowerCase().split('-')[0],
        hook30Cosine: windows.find((w) => w.key === 'hook30')?.cosine ?? null,
        hook60Cosine: windows.find((w) => w.key === 'hook60')?.cosine ?? null,
        bodyWindowsCompared: body.length,
        bodyMeanCosine:
          body.length >= 3 ? body.reduce((sum, w) => sum + w.cosine, 0) / body.length : null,
        windows,
      });
    }
  }
  return {
    samples: samples.length,
    samplesWithEmbeddings: samples.filter((sample) => sample.windows.length > 0).length,
    comparedPairs: pairs.length,
    pairs,
    calibrated: false as const,
    caveat:
      'Aligned sampled windows only; cosine similarity is not copying or demonetization evidence.',
  };
}
