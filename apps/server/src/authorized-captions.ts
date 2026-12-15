import type { TranscriptRecord } from '@hype/db';
import { z } from 'zod';

const schema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/),
  authorized: z.literal(true),
  observedAt: z.iso.datetime(),
  sourceUrl: z.url().refine((value) => new URL(value).protocol === 'https:'),
  segments: z
    .array(
      z.object({
        startMs: z.number().int().nonnegative(),
        endMs: z.number().int().nonnegative(),
        text: z.string().trim().min(1).max(5000),
      }),
    )
    .min(1)
    .max(20_000),
});

/** Import owner-provided or otherwise authorized timed captions without a network request. */
export function authorizedCaptionRecords(input: unknown, now: number) {
  const rows = z.array(schema).max(200).parse(input);
  const records = new Map<string, TranscriptRecord>();
  for (const row of rows) {
    const at = Date.parse(row.observedAt);
    if (at > now || row.segments.some((cue) => cue.endMs < cue.startMs)) {
      throw new Error('Invalid authorized caption record');
    }
    const key = JSON.stringify([row.videoId, row.language]);
    if (records.has(key)) throw new Error('Duplicate authorized caption track');
    records.set(key, {
      videoId: row.videoId,
      language: row.language,
      state: 'ready',
      updatedAt: at,
      source: 'authorized_local_import',
      segmentsJson: JSON.stringify(row.segments),
      error: null,
    });
  }
  return records;
}

export function withAuthorizedCaptions(
  records: ReadonlyMap<string, TranscriptRecord>,
  fallback: (videoId: string) => TranscriptRecord[],
) {
  return (videoId: string) => {
    const merged = new Map(fallback(videoId).map((row) => [row.language, row]));
    for (const row of records.values()) {
      if (row.videoId === videoId) merged.set(row.language, row);
    }
    return [...merged.values()];
  };
}
