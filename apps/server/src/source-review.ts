import { z } from 'zod';
import type { CaseEvent } from './monetization-cases.js';

const reviewSchema = z.object({
  caseId: z.string().min(1).max(120),
  event: z.enum(['suspended', 'appeal_submitted', 'appeal_rejected', 'restored']),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sourceUrl: z.url().refine((value) => new URL(value).protocol === 'https:'),
  reviewedAt: z.iso.datetime(),
  state: z.enum(['supported', 'contradicted', 'unavailable', 'inconclusive']),
  note: z.string().trim().min(1).max(2000),
});

type Review = z.infer<typeof reviewSchema>;

function key(row: Pick<Review, 'caseId' | 'event' | 'eventDate' | 'sourceUrl'>) {
  const url = new URL(row.sourceUrl);
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(name) || ['fbclid', 'gclid'].includes(name)) {
      url.searchParams.delete(name);
    }
  }
  url.searchParams.sort();
  return JSON.stringify([row.caseId, row.event, row.eventDate, url.toString()]);
}

export function buildSourceReview(events: readonly CaseEvent[], input: unknown, now: number) {
  const known = new Map(events.map((event) => [key(event), event]));
  const reviews = new Map<string, Review[]>();
  let invalidRows = 0;
  let duplicateRows = 0;
  const seen = new Set<string>();
  if (!Array.isArray(input)) invalidRows++;
  for (const row of Array.isArray(input) ? input : []) {
    const parsed = reviewSchema.safeParse(row);
    if (!parsed.success) {
      invalidRows++;
      continue;
    }
    const value = parsed.data;
    const id = key(value);
    const reviewedAt = Date.parse(value.reviewedAt);
    if (!known.has(id) || reviewedAt > now || reviewedAt < Date.parse(value.eventDate)) {
      invalidRows++;
      continue;
    }
    const signature = JSON.stringify([id, value.reviewedAt, value.state, value.note]);
    if (seen.has(signature)) {
      duplicateRows++;
      continue;
    }
    seen.add(signature);
    const group = reviews.get(id) ?? [];
    group.push(value);
    reviews.set(id, group);
  }
  const rows = [...known].map(([id, event]) => {
    const history = reviews.get(id) ?? [];
    const states = new Set(history.map((row) => row.state));
    return {
      caseId: event.caseId,
      event: event.event,
      eventDate: event.eventDate,
      sourceUrl: event.sourceUrl,
      state: states.size > 1 ? 'conflicting' : (history[0]?.state ?? 'pending'),
      reviews: history.sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt)),
      independentlyVerified: false as const,
    };
  });
  rows.sort(
    (a, b) =>
      Number(b.state === 'pending') - Number(a.state === 'pending') ||
      a.caseId.localeCompare(b.caseId) ||
      a.eventDate.localeCompare(b.eventDate),
  );
  const counts = Object.fromEntries(
    ['pending', 'supported', 'contradicted', 'unavailable', 'inconclusive', 'conflicting'].map(
      (state) => [state, rows.filter((row) => row.state === state).length],
    ),
  );
  return { counts, rows, invalidRows, duplicateRows };
}
