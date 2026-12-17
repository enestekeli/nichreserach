import type { TranscriptRecord } from '@hype/db';
import { z } from 'zod';
import { hookWindows, type planCaseScripts, readCaseCues } from './case-script-research.js';
import type { CaseEvent } from './monetization-cases.js';

const DAY = 86_400_000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const channelId = z.string().regex(/^UC[A-Za-z0-9_-]{22}$/);
const controlSchema = z.object({
  channelId,
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/),
  niche: z.string().trim().min(1).max(160),
  publishedDate: date,
  durationSec: z.number().int().min(480).max(3600),
  authorized: z.boolean(),
  sourceUrl: z.url().refine((value) => new URL(value).protocol === 'https:'),
  activeEvidence: z.object({
    kind: z.enum(['owner_studio', 'platform_statement']),
    observedDate: date,
    sourceUrl: z.url().refine((value) => new URL(value).protocol === 'https:'),
  }),
});

export type ControlVideo = z.infer<typeof controlSchema>;
type CaseVideo = ReturnType<typeof planCaseScripts>['videos'][number];

function validDate(value: string, now: number) {
  const at = Date.parse(value);
  return Number.isFinite(at) && at <= now && new Date(at).toISOString().slice(0, 10) === value;
}

export function parseControls(input: unknown, now: number) {
  const rows = z.array(z.unknown()).parse(input);
  const seen = new Map<string, ControlVideo>();
  const conflicts = new Set<string>();
  const metadata = new Map<string, string>();
  let invalidRows = 0;
  for (const row of rows) {
    const parsed = controlSchema.safeParse(row);
    if (!parsed.success) {
      invalidRows += 1;
      continue;
    }
    const video = parsed.data;
    if (
      !validDate(video.publishedDate, now) ||
      !validDate(video.activeEvidence.observedDate, now) ||
      video.activeEvidence.observedDate < video.publishedDate ||
      Date.parse(video.activeEvidence.observedDate) - Date.parse(video.publishedDate) > 30 * DAY
    ) {
      invalidRows += 1;
      continue;
    }
    const identity = JSON.stringify([
      video.channelId,
      video.publishedDate,
      video.durationSec,
      video.niche,
    ]);
    const previous = metadata.get(video.videoId);
    if (previous !== undefined && previous !== identity) conflicts.add(video.videoId);
    metadata.set(video.videoId, identity);
    const key = JSON.stringify([video.videoId, video.language]);
    const old = seen.get(key);
    if (old && JSON.stringify(old) !== JSON.stringify(video)) conflicts.add(video.videoId);
    else seen.set(key, video);
  }
  const owners = new Map<string, Set<string>>();
  for (const video of seen.values()) {
    const ids = owners.get(video.videoId) ?? new Set<string>();
    ids.add(video.channelId);
    owners.set(video.videoId, ids);
  }
  const videos = [...seen.values()].filter(
    (v) => !conflicts.has(v.videoId) && owners.get(v.videoId)?.size === 1,
  );
  return { videos, invalidRows, conflictingRows: seen.size - videos.length };
}

function comparable(a: CaseVideo, b: CaseVideo | ControlVideo) {
  const gap = Math.abs(Date.parse(a.publishedDate) - Date.parse(b.publishedDate)) / DAY;
  const ratio = b.durationSec / a.durationSec;
  return a.language === b.language && gap <= 30 && ratio >= 0.8 && ratio <= 1.25;
}

function distance(a: CaseVideo, b: CaseVideo | ControlVideo) {
  return (
    Math.abs(Date.parse(a.publishedDate) - Date.parse(b.publishedDate)) / (30 * DAY) +
    Math.abs(Math.log(b.durationSec / a.durationSec))
  );
}

/** Maximum cardinality, with deterministic proximity preference (not minimum global cost). */
function matchVideos<T extends CaseVideo | ControlVideo>(
  before: readonly CaseVideo[],
  options: (video: CaseVideo) => T[],
) {
  const adjacency = new Map(
    before.map((video) => [
      video.videoId,
      options(video).sort(
        (a, b) => distance(video, a) - distance(video, b) || a.videoId.localeCompare(b.videoId),
      ),
    ]),
  );
  const chosen = new Map<string, T>();
  const owners = new Map<string, string>();
  function augment(start: string) {
    const queue = [start];
    const visited = new Set([start]);
    const links = new Map<string, { left: string; option: T }>();
    for (let i = 0; i < queue.length; i++) {
      const left = queue[i];
      if (!left) continue;
      for (const option of adjacency.get(left) ?? []) {
        if (links.has(option.videoId)) continue;
        links.set(option.videoId, { left, option });
        const owner = owners.get(option.videoId);
        if (!owner) {
          let right = option.videoId;
          while (true) {
            const link = links.get(right);
            if (!link) throw new Error('Matching path invariant');
            const old = chosen.get(link.left);
            chosen.set(link.left, link.option);
            owners.set(right, link.left);
            if (!old) return;
            right = old.videoId;
          }
        }
        if (!visited.has(owner)) {
          visited.add(owner);
          queue.push(owner);
        }
      }
    }
  }
  for (const video of before) augment(video.videoId);
  return chosen;
}

/** Matched descriptive comparisons, not a causal study or verified risk classifier. */
export function compareCaseHooks(
  caseVideos: readonly CaseVideo[],
  controls: readonly ControlVideo[],
  events: readonly CaseEvent[],
  records: (videoId: string) => TranscriptRecord[],
) {
  const caseChannels = new Set(events.flatMap((e) => (e.channelId ? [e.channelId] : [])));
  const nicheByCase = new Map<string, Set<string>>();
  for (const event of events) {
    const niches = nicheByCase.get(event.caseId) ?? new Set<string>();
    niches.add(event.niche);
    nicheByCase.set(event.caseId, niches);
  }
  const before = caseVideos
    .filter((v) => v.authorized && v.phase === 'before_suspension')
    .sort((a, b) => a.caseId.localeCompare(b.caseId) || a.videoId.localeCompare(b.videoId));
  // Preserve one unit per video, even when several caption tracks are available.
  const seenBefore = new Set<string>();
  const uniqueBefore = before.filter((video) => {
    if (seenBefore.has(video.videoId)) return false;
    seenBefore.add(video.videoId);
    return true;
  });
  const pairs = [];
  const counts = { eligibleBefore: 0, unmatchedControl: 0, unmatchedAfter: 0 };
  const read = (video: CaseVideo | ControlVideo) => {
    const record = records(video.videoId).find(
      (r) => r.videoId === video.videoId && r.language === video.language,
    );
    const cues = readCaseCues(record, video.durationSec);
    return cues ? hookWindows(cues, video.language) : null;
  };
  function pair(a: CaseVideo, b: CaseVideo | ControlVideo, kind: string) {
    const left = read(a);
    const right = read(b);
    const niches = nicheByCase.get(a.caseId);
    const windows = [15, 30, 60, 120].map((seconds) => {
      const l = left?.find((w) => w.seconds === seconds);
      const r = right?.find((w) => w.seconds === seconds);
      const usable = (w: typeof l) =>
        w?.reachesWindow && w.completeCues >= 2 && (w.firstCueMs ?? Infinity) <= 5000;
      const measured = usable(l) && usable(r) && l && r;
      return {
        seconds,
        measured: Boolean(measured),
        wordCountDelta: measured ? r.wordCount - l.wordCount : null,
        questionMarkDelta: measured ? r.questionMarks - l.questionMarks : null,
        phraseDeltas:
          measured && l.phraseHints && r.phraseHints
            ? l.phraseHints.map((hint) => ({
                kind: hint.kind,
                delta: (r.phraseHints?.find((h) => h.kind === hint.kind)?.count ?? 0) - hint.count,
              }))
            : null,
      };
    });
    return {
      kind,
      caseId: a.caseId,
      leftVideoId: a.videoId,
      leftChannelId: a.channelId,
      rightVideoId: b.videoId,
      rightChannelId: b.channelId,
      language: a.language,
      niche: niches?.size === 1 ? ([...niches][0] ?? 'unknown') : 'unknown',
      publicationGapDays: Math.abs(Date.parse(a.publishedDate) - Date.parse(b.publishedDate)) / DAY,
      durationRatio: b.durationSec / a.durationSec,
      activeEvidence: 'activeEvidence' in b ? b.activeEvidence : null,
      windows,
    };
  }
  const caseVideoIds = new Set(caseVideos.map((video) => video.videoId));
  const controlMatches = matchVideos(uniqueBefore, (a) => {
    const niches = nicheByCase.get(a.caseId);
    const niche = niches?.size === 1 ? [...niches][0] : null;
    return controls.filter(
      (b) =>
        b.authorized &&
        niche !== null &&
        niche !== 'unknown' &&
        b.niche === niche &&
        !caseChannels.has(b.channelId) &&
        !caseVideoIds.has(b.videoId) &&
        comparable(a, b) &&
        a.suspensionDate !== null &&
        Math.abs(Date.parse(b.activeEvidence.observedDate) - Date.parse(a.suspensionDate)) <=
          30 * DAY,
    );
  });
  const afterMatches = matchVideos(uniqueBefore, (a) =>
    caseVideos.filter(
      (b) =>
        b.authorized &&
        b.caseId === a.caseId &&
        b.channelId === a.channelId &&
        b.phase === 'after_restoration' &&
        b.videoId !== a.videoId &&
        comparable(a, b),
    ),
  );
  for (const a of uniqueBefore) {
    counts.eligibleBefore++;
    const control = controlMatches.get(a.videoId);
    if (control) pairs.push(pair(a, control, 'matched_control'));
    else counts.unmatchedControl++;
    const after = afterMatches.get(a.videoId);
    if (after) pairs.push(pair(a, after, 'before_after_restoration'));
    else counts.unmatchedAfter++;
  }
  return {
    ...counts,
    pairs,
    pairsWithMeasuredHook30: pairs.filter((p) =>
      p.windows.some((w) => w.seconds === 30 && w.measured),
    ).length,
    calibrated: false as const,
    independentlyVerified: false as const,
    caveat:
      'Curated evidence only. Matching is exploratory; caption deltas do not establish causality or retention.',
  };
}
