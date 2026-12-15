// Adapter for locally generated Unslop channel-check JSON reports.
// Upstream schema: https://github.com/udify-hq/unslop-channel/blob/main/src/types.ts
// Reports are third-party observations, not official YouTube decisions.

const DAY = 86_400_000;
const LEVELS = new Set(['pass', 'review', 'fail', 'info', 'skipped']);
const CALIBRATION = new Set(['backed', 'early', 'policy-rule', 'not-yet', 'being-calibrated']);

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function parseSignal(input: unknown) {
  const row = object(input);
  if (!row || typeof row.id !== 'string' || !row.id || typeof row.level !== 'string') {
    return null;
  }
  if (!LEVELS.has(row.level)) return null;
  const calibration =
    typeof row.calibration === 'string' && CALIBRATION.has(row.calibration)
      ? row.calibration
      : 'unknown';
  const level =
    row.level === 'fail' && calibration !== 'backed' && calibration !== 'policy-rule'
      ? 'review'
      : row.level;
  const evidence = Array.isArray(row.evidence)
    ? row.evidence.slice(0, 5).flatMap((item: unknown) => {
        const entry = object(item);
        return entry && typeof entry.ref === 'string' && typeof entry.label === 'string'
          ? [{ ref: entry.ref.slice(0, 200), label: entry.label.slice(0, 500) }]
          : [];
      })
    : [];
  return {
    id: row.id.slice(0, 100),
    format: row.format === 'long' || row.format === 'shorts' ? row.format : null,
    level,
    calibration,
    evidence,
  };
}

export function parseUnslopReports(input: unknown, now: number) {
  const reports = new Map<string, NonNullable<ReturnType<typeof parseReport>>>();
  let invalidRows = 0;
  if (!Array.isArray(input)) return { reports, invalidRows: 1 };
  for (const item of input) {
    const parsed = parseReport(item, now);
    if (!parsed) {
      invalidRows += 1;
      continue;
    }
    const previous = reports.get(parsed.channelId);
    if (!previous || parsed.observedAt > previous.observedAt) {
      reports.set(parsed.channelId, parsed);
    }
  }
  return { reports, invalidRows };
}

function parseReport(input: unknown, now: number) {
  const wrapper = object(input);
  if (!wrapper || typeof wrapper.observedAt !== 'string') return null;
  const at = Date.parse(wrapper.observedAt);
  if (!Number.isFinite(at) || at > now) return null;
  const report = object(wrapper.report);
  if (!report || report.tool !== 'unslop-channel' || report.type !== 'channel-check') {
    return null;
  }
  const channel = object(report.channel);
  const overall = object(report.overall);
  const videos = count(report.videosAnalyzed);
  const transcripts = count(report.transcriptsAnalyzed);
  if (
    !channel ||
    typeof channel.id !== 'string' ||
    !/^UC[A-Za-z0-9_-]{22}$/.test(channel.id) ||
    typeof report.version !== 'string' ||
    videos === null ||
    transcripts === null ||
    !overall ||
    typeof overall.level !== 'string' ||
    !LEVELS.has(overall.level) ||
    !Array.isArray(report.signals) ||
    report.signals.length === 0 ||
    report.signals.length > 100
  ) {
    return null;
  }
  const signals = report.signals.map(parseSignal);
  if (signals.some((signal) => signal === null)) return null;
  const valid = signals.filter((signal) => signal !== null);
  const measured = valid.filter((signal) => signal.level !== 'skipped');
  const flags = valid.filter((signal) => signal.level === 'review' || signal.level === 'fail');
  const stale = now - at > 14 * DAY;
  const incomplete =
    report.partial === true ||
    overall.notEnough !== undefined ||
    overall.level === 'skipped' ||
    videos < 5 ||
    transcripts < 2 ||
    valid.some((signal) => signal.level === 'skipped');
  return {
    channelId: channel.id,
    observedAt: new Date(at).toISOString(),
    version: report.version.slice(0, 100),
    stale,
    incomplete,
    videosAnalyzed: videos,
    transcriptsAnalyzed: transcripts,
    measuredRules: measured.length,
    flags,
    signals: valid,
    status: stale
      ? 'stale'
      : flags.length
        ? 'review_findings'
        : incomplete
          ? 'insufficient_evidence'
          : 'no_flags_on_measured_rules',
    independentlyVerified: false as const,
    policyComplianceVerified: false as const,
  };
}
