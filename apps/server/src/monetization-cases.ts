import { z } from 'zod';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const label = z.string().trim().min(1).max(160);
const schema = z.object({
  caseId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,119}$/),
  channelName: label,
  channelId: z
    .string()
    .regex(/^UC[A-Za-z0-9_-]{22}$/)
    .nullable(),
  niche: label,
  event: z.enum(['suspended', 'appeal_submitted', 'appeal_rejected', 'restored']),
  eventDate: date,
  sourceType: z.enum(['creator_report', 'platform_statement', 'secondary_report']),
  sourceUrl: z.url().refine((value) => new URL(value).protocol === 'https:'),
  reason: z.enum([
    'repetitive',
    'unsatisfying',
    'reused',
    'mass_produced',
    'related_channel',
    'other',
    'unknown',
  ]),
});

export type CaseEvent = z.infer<typeof schema>;

export function parseCaseEvents(input: unknown, now: number) {
  const events: CaseEvent[] = [];
  const seen = new Map<string, CaseEvent>();
  const conflictingCases = new Set<string>();
  let invalidRows = 0;
  let duplicateRows = 0;
  if (!Array.isArray(input)) return { events, invalidRows: 1, duplicateRows };
  for (const row of input) {
    const parsed = schema.safeParse(row);
    if (!parsed.success) {
      invalidRows += 1;
      continue;
    }
    const event = parsed.data;
    const at = Date.parse(event.eventDate);
    if (
      !Number.isFinite(at) ||
      at > now ||
      new Date(at).toISOString().slice(0, 10) !== event.eventDate
    ) {
      invalidRows += 1;
      continue;
    }
    const key = JSON.stringify([event.caseId, event.event, event.eventDate, event.sourceUrl]);
    const previous = seen.get(key);
    if (previous) {
      duplicateRows += 1;
      const oldMetadata = JSON.stringify({ ...previous, channelId: null });
      const newMetadata = JSON.stringify({ ...event, channelId: null });
      if (
        oldMetadata !== newMetadata ||
        (previous.channelId && event.channelId && previous.channelId !== event.channelId)
      ) {
        conflictingCases.add(event.caseId);
        invalidRows += 1;
      } else if (previous.channelId === null && event.channelId !== null) {
        seen.set(key, event);
      }
      continue;
    }
    seen.set(key, event);
  }
  for (const event of seen.values()) {
    if (!conflictingCases.has(event.caseId)) events.push(event);
  }
  return { events, invalidRows, duplicateRows };
}

/** Historical case reports, not a representative sample or current YPP verification. */
export function summarizeCases(events: readonly CaseEvent[]) {
  const byCase = new Map<string, CaseEvent[]>();
  for (const event of events) {
    const items = byCase.get(event.caseId) ?? [];
    items.push(event);
    byCase.set(event.caseId, items);
  }
  const cases = [...byCase.entries()].map(([caseId, rows]) => {
    const ordered = [...rows].sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    const first = ordered[0];
    if (!first) throw new Error('Empty case');
    const ids = new Set(ordered.flatMap((row) => (row.channelId ? [row.channelId] : [])));
    const niches = new Set(ordered.map((row) => row.niche));
    const conflict = ids.size > 1 || niches.size > 1;
    const latestDecision = ordered.filter((row) => row.event !== 'appeal_submitted').at(-1);
    const dateConflict = latestDecision
      ? ordered.some(
          (row) =>
            row.eventDate === latestDecision.eventDate &&
            row.event !== 'appeal_submitted' &&
            (row.event === 'restored') !== (latestDecision.event === 'restored'),
        )
      : false;
    return {
      caseId,
      channelName: first.channelName,
      channelId: ids.size === 1 ? ([...ids][0] ?? null) : null,
      niche: niches.size === 1 ? first.niche : 'unknown',
      outcome:
        conflict || dateConflict || !latestDecision
          ? 'unknown'
          : latestDecision.event === 'restored'
            ? 'reported_restored'
            : 'reported_suspended',
      conflict: conflict || dateConflict,
      sources: [...new Set(ordered.map((row) => row.sourceUrl))],
      events: ordered,
      independentlyVerified: false as const,
    };
  });
  const byNiche = new Map<
    string,
    { cases: number; reportedRestored: number; reportedSuspended: number; unknown: number }
  >();
  for (const item of cases) {
    const group = byNiche.get(item.niche) ?? {
      cases: 0,
      reportedRestored: 0,
      reportedSuspended: 0,
      unknown: 0,
    };
    group.cases += 1;
    if (item.outcome === 'reported_restored') group.reportedRestored += 1;
    else if (item.outcome === 'reported_suspended') group.reportedSuspended += 1;
    else group.unknown += 1;
    byNiche.set(item.niche, group);
  }
  return {
    caseCount: cases.length,
    eventCount: events.length,
    resolvedChannelIds: cases.filter((item) => item.channelId !== null && !item.conflict).length,
    byNiche: [...byNiche.entries()].map(([niche, counts]) => ({ niche, ...counts })),
    cases,
    caveat: 'Historical reports, not current status or a representative denominator. No risk rate.',
  };
}
