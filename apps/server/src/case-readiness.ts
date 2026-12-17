import type { compareCaseHooks } from './case-hook-comparison.js';
import type { planCaseScripts } from './case-script-research.js';
import type { summarizeCases } from './monetization-cases.js';

type Case = ReturnType<typeof summarizeCases>['cases'][number];
type Video = ReturnType<typeof planCaseScripts>['videos'][number];
type Pair = ReturnType<typeof compareCaseHooks>['pairs'][number];

function distinct(values: readonly string[]) {
  return new Set(values).size;
}

/** Planning evidence only; no inference of verification or monetization status. */
export function buildCaseReadiness(
  cases: readonly Case[],
  videos: readonly Video[],
  pairs: readonly Pair[],
) {
  const rows = cases.map((item) => {
    const linked = item.channelId !== null && !item.conflict;
    const suspensions = [
      ...new Set(item.events.filter((e) => e.event === 'suspended').map((e) => e.eventDate)),
    ];
    const restorations = [
      ...new Set(item.events.filter((e) => e.event === 'restored').map((e) => e.eventDate)),
    ];
    const suspension = suspensions[0];
    const restoration = restorations[0];
    const timeline =
      suspensions.length === 1 &&
      restorations.length <= 1 &&
      (!restoration || (suspension !== undefined && restoration > suspension));
    const authorized = videos.filter(
      (v) => v.caseId === item.caseId && v.channelId === item.channelId && v.authorized,
    );
    const before = new Set(
      authorized.filter((v) => v.phase === 'before_suspension').map((v) => v.videoId),
    );
    const after = new Set(
      authorized.filter((v) => v.phase === 'after_restoration').map((v) => v.videoId),
    );
    const matched = pairs.filter(
      (p) =>
        p.caseId === item.caseId &&
        p.leftChannelId === item.channelId &&
        before.has(p.leftVideoId),
    );
    const controls = matched.filter(
      (p) =>
        p.kind === 'matched_control' &&
        p.rightChannelId !== item.channelId &&
        p.activeEvidence !== null,
    );
    const matchedAfter = distinct(
      matched
        .filter(
          (p) =>
            p.kind === 'before_after_restoration' &&
            p.rightChannelId === item.channelId &&
            after.has(p.rightVideoId),
        )
        .map((p) => p.rightVideoId),
    );
    const controlChannels = distinct(controls.map((p) => p.rightChannelId));
    const blockers: string[] = [];
    if (!linked) blockers.push('unresolved_identity');
    if (!timeline) blockers.push('ambiguous_timeline');
    if (item.events.every((e) => e.sourceType === 'secondary_report')) {
      blockers.push('secondary_only');
    }
    if (item.niche === 'unknown') blockers.push('unknown_niche');
    if (!before.size) blockers.push('no_authorized_before');
    if (!controls.length) blockers.push('no_matched_control');
    else if (controlChannels === 1) blockers.push('single_control_channel');
    if (item.outcome === 'reported_restored') {
      if (!after.size) blockers.push('no_authorized_after');
      else if (!matchedAfter) blockers.push('no_matched_after');
    }
    return {
      caseId: item.caseId,
      linked,
      timeline,
      sourceCount: distinct(item.sources),
      sourceTypes: [...new Set(item.events.map((e) => e.sourceType))].sort(),
      authorizedBefore: before.size,
      authorizedAfter: after.size,
      matchedControls: distinct(controls.map((p) => p.rightVideoId)),
      controlChannels,
      matchedAfter,
      blockers,
      comparable:
        linked && timeline && item.niche !== 'unknown' && before.size > 0 && controls.length > 0,
      independentlyVerified: false as const,
    };
  });
  return {
    counts: {
      comparableCases: rows.filter((row) => row.comparable).length,
      unresolvedCases: rows.filter((row) => !row.linked).length,
    },
    cases: rows,
    caveat: 'Planning coverage only; selected cases and controls are not representative.',
  };
}
