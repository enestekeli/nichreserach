import type { TranscriptRecord, TranscriptSegment } from '@hype/db';
import { z } from 'zod';
import type { CaseEvent } from './monetization-cases.js';

const manifestRow = z.object({
  caseId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,119}$/),
  channelId: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/),
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/),
  publishedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationSec: z.number().int().min(480).max(3600),
  sourceUrl: z.url().refine((value) => new URL(value).protocol === 'https:'),
  authorized: z.boolean(),
});

export type CaseScriptVideo = z.infer<typeof manifestRow>;

function dateMs(value: string): number | null {
  const at = Date.parse(value);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value ? at : null;
}

/** Exact case/channel links only. Never match on display name. */
export function planCaseScripts(input: unknown, events: readonly CaseEvent[], now: number) {
  const rows = z.array(z.unknown()).parse(input);
  const byCase = new Map<string, CaseEvent[]>();
  for (const event of events) {
    const items = byCase.get(event.caseId) ?? [];
    items.push(event);
    byCase.set(event.caseId, items);
  }
  const unique = new Map<string, CaseScriptVideo>();
  const conflicts = new Set<string>();
  let invalidRows = 0;
  let unmatchedRows = 0;
  let duplicateRows = 0;
  for (const row of rows) {
    const parsed = manifestRow.safeParse(row);
    if (!parsed.success) {
      invalidRows += 1;
      continue;
    }
    const video = parsed.data;
    const published = dateMs(video.publishedDate);
    if (published === null || published > now) {
      invalidRows += 1;
      continue;
    }
    const matching = byCase.get(video.caseId) ?? [];
    const owners = new Set(matching.flatMap((e) => (e.channelId ? [e.channelId] : [])));
    if (owners.size !== 1 || !owners.has(video.channelId)) {
      unmatchedRows += 1;
      continue;
    }
    const key = JSON.stringify([video.caseId, video.videoId, video.language]);
    const existing = unique.get(key);
    if (existing) {
      duplicateRows += 1;
      if (
        existing.publishedDate !== video.publishedDate ||
        existing.durationSec !== video.durationSec ||
        existing.authorized !== video.authorized ||
        existing.channelId !== video.channelId
      ) {
        conflicts.add(key);
      }
      continue;
    }
    unique.set(key, video);
  }
  // A video cannot belong to two channel IDs, even across distinct case IDs.
  const videoOwners = new Map<string, Set<string>>();
  for (const video of unique.values()) {
    const owners = videoOwners.get(video.videoId) ?? new Set<string>();
    owners.add(video.channelId);
    videoOwners.set(video.videoId, owners);
  }
  const accepted = [...unique.entries()]
    .filter(([key, video]) => !conflicts.has(key) && videoOwners.get(video.videoId)?.size === 1)
    .map(([, video]) => {
      const history = byCase.get(video.caseId) ?? [];
      const suspensions = [
        ...new Set(history.filter((e) => e.event === 'suspended').map((e) => e.eventDate)),
      ].sort();
      const restorations = [
        ...new Set(history.filter((e) => e.event === 'restored').map((e) => e.eventDate)),
      ].sort();
      const suspension = suspensions[0];
      const restoration = restorations[0];
      const at = Date.parse(video.publishedDate);
      const suspendedAt = suspension ? Date.parse(suspension) : null;
      const restoredAt = restoration ? Date.parse(restoration) : null;
      const ambiguous = suspensions.length !== 1 || restorations.length > 1;
      const phase =
        ambiguous || suspendedAt === null || (restoredAt !== null && restoredAt <= suspendedAt)
          ? 'unknown'
          : at === suspendedAt || at === restoredAt
            ? 'boundary_day'
            : at < suspendedAt
              ? 'before_suspension'
              : restoredAt !== null && at > restoredAt
                ? 'after_restoration'
                : 'after_suspension';
      return { ...video, phase, suspensionDate: suspension ?? null };
    });
  return {
    videos: accepted,
    invalidRows,
    unmatchedRows,
    duplicateRows,
    conflictingRows: unique.size - accepted.length,
    unresolvedCases: [...byCase.entries()].filter(([, list]) => {
      return new Set(list.flatMap((e) => (e.channelId ? [e.channelId] : []))).size !== 1;
    }).length,
  };
}

const cuesSchema = z.array(
  z.object({
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    text: z.string().min(1),
  }),
);

export function readCaseCues(record: TranscriptRecord | undefined, durationSec: number) {
  if (!record || record.state !== 'ready' || !record.segmentsJson) return null;
  try {
    const cues = cuesSchema.parse(JSON.parse(record.segmentsJson));
    if (cues.some((cue) => cue.endMs < cue.startMs)) return null;
    const valid = cues.filter((cue) => cue.startMs < durationSec * 1000);
    return valid.length ? valid.sort((a, b) => a.startMs - b.startMs) : null;
  } catch {
    return null;
  }
}

export function hookWindows(cues: readonly TranscriptSegment[]) {
  return [15, 30, 60, 120].map((seconds) => {
    const limit = seconds * 1000;
    const complete = cues.filter((cue) => cue.endMs <= limit && cue.startMs < limit);
    const crossing = cues.filter((cue) => cue.startMs < limit && cue.endMs > limit);
    const text = complete.map((cue) => cue.text).join(' ');
    const questionMarks = (text.match(/[?¿؟]/gu) ?? []).length;
    const wordCount = (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
    const firstCueMs = cues[0]?.startMs ?? null;
    const reachesWindow = cues.some((cue) => cue.endMs >= limit);
    return {
      seconds,
      completeCues: complete.length,
      boundaryCuesExcluded: crossing.length,
      wordCount,
      questionMarks,
      firstCueMs,
      reachesWindow,
      hasOpeningEvidence: firstCueMs !== null && firstCueMs < limit && complete.length > 0,
      // Neither punctuation nor caption coverage measures manipulation or retention.
    };
  });
}

export function buildCaseScriptReport(
  plan: ReturnType<typeof planCaseScripts>,
  records: (id: string) => TranscriptRecord[],
  now: number,
) {
  const videos = plan.videos.map((video) => {
    const record = video.authorized
      ? records(video.videoId).find((row) => row.language === video.language)
      : undefined;
    const cues = readCaseCues(record, video.durationSec);
    return {
      ...video,
      captionState: !video.authorized
        ? 'not_authorized'
        : cues
          ? 'ready'
          : record?.state === 'ready'
            ? 'invalid'
            : record?.state ?? 'missing',
      captionSource: record?.source ?? null,
      captionObservedAt: record ? new Date(record.updatedAt).toISOString() : null,
      hookWindows: cues ? hookWindows(cues) : null,
    };
  });
  const groups = new Map<string, { phase: string; language: string; videos: number; ready: number }>();
  for (const video of videos) {
    const key = JSON.stringify([video.phase, video.language]);
    const group = groups.get(key) ?? {
      phase: video.phase,
      language: video.language,
      videos: 0,
      ready: 0,
    };
    group.videos += 1;
    if (video.captionState === 'ready') group.ready += 1;
    groups.set(key, group);
  }
  return {
    schema: 'hype-radar.case-script-research.v1',
    createdAt: new Date(now).toISOString(),
    scope: {
      invalidRows: plan.invalidRows,
      unmatchedRows: plan.unmatchedRows,
      duplicateRows: plan.duplicateRows,
      conflictingRows: plan.conflictingRows,
      unresolvedCases: plan.unresolvedCases,
      videos: videos.length,
      ready: videos.filter((v) => v.captionState === 'ready').length,
      byPhaseLanguage: [...groups.values()],
    },
    videos,
    caveats: [
      'Curated links and dates are not independently verified. No name-based identity matching.',
      'Day precision: boundary days are excluded from before/after groups.',
      'Only authorized caption records are read. No raw transcript text in this report.',
      'Caption punctuation and word counts are descriptive, not policy or retention measurements.',
      'Missing or incomplete captions are not evidence of low risk.',
      'Before/after associations are not causal evidence.',
    ],
  };
}

