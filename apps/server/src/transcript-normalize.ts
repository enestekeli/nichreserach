import type { TranscriptSegment } from '@hype/db';
import { z } from 'zod';

const Json3 = z.object({
  events: z.array(
    z.object({
      tStartMs: z.number().finite().nonnegative().optional(),
      dDurationMs: z.number().finite().nonnegative().optional(),
      segs: z.array(z.object({ utf8: z.string().optional() })).optional(),
    }),
  ),
});

/** Preserve caption timing, remove only identical overlapping captions. */
export function normalizeJson3(input: unknown): TranscriptSegment[] {
  const { events } = Json3.parse(input);
  const segments: TranscriptSegment[] = [];
  for (const event of events) {
    if (event.tStartMs === undefined || !event.segs?.length) continue;
    const text = event.segs
      .map((segment) => segment.utf8 ?? '')
      .join('')
      .replace(/\s+/gu, ' ')
      .trim();
    if (!text) continue;
    const startMs = event.tStartMs;
    const endMs = startMs + (event.dDurationMs ?? 0);
    segments.push({ startMs, endMs, text });
  }
  segments.sort((a, b) => a.startMs - b.startMs);
  const result: TranscriptSegment[] = [];
  for (const segment of segments) {
    const previous = result.at(-1);
    if (previous && previous.text === segment.text && segment.startMs < previous.endMs) {
      previous.endMs = Math.max(previous.endMs, segment.endMs);
      continue;
    }
    result.push(segment);
  }
  return result;
}
