export interface ViewObservation {
  observedAt: number;
  views: number;
}

export interface ViewGrowth {
  from: number;
  to: number;
  elapsedHours: number;
  deltaViews: number;
  viewsPerDay: number;
}

const HOUR_MS = 3_600_000;

/** Observed growth, not a projection. Missing/stale windows remain null. */
export function measureViewGrowth(
  observations: readonly ViewObservation[],
  now: number,
  windowHours: number,
  toleranceHours: number,
): ViewGrowth | null {
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(windowHours) ||
    !Number.isFinite(toleranceHours) ||
    windowHours <= 0 ||
    toleranceHours < 0 ||
    toleranceHours >= windowHours
  )
    return null;
  const sorted = observations
    .filter(
      (p) =>
        Number.isFinite(p.observedAt) &&
        p.observedAt <= now &&
        Number.isFinite(p.views) &&
        p.views >= 0,
    )
    .sort((a, b) => b.observedAt - a.observedAt);
  const latest = sorted[0];
  if (!latest || now - latest.observedAt > toleranceHours * HOUR_MS) return null;
  const target = latest.observedAt - windowHours * HOUR_MS;
  const earlier = sorted
    .filter((p) => p.observedAt < latest.observedAt)
    .sort((a, b) => Math.abs(a.observedAt - target) - Math.abs(b.observedAt - target))[0];
  if (!earlier || Math.abs(earlier.observedAt - target) > toleranceHours * HOUR_MS) {
    return null;
  }
  const elapsedHours = (latest.observedAt - earlier.observedAt) / HOUR_MS;
  const deltaViews = latest.views - earlier.views;
  // Corrections are not negative audience growth.
  if (deltaViews < 0) return null;
  return {
    from: earlier.observedAt,
    to: latest.observedAt,
    elapsedHours,
    deltaViews,
    viewsPerDay: (deltaViews * 24) / elapsedHours,
  };
}

export interface DailyMomentum {
  recent: ViewGrowth;
  previous: ViewGrowth;
  changeViewsPerDay: number;
  ratio: number | null;
  state: 'breakout' | 'accelerating' | 'slowing' | 'stable' | 'low_baseline';
}

/** Two adjacent, non-overlapping 18–30h observation intervals; not a forecast. */
export function measureDailyMomentum(
  observations: readonly ViewObservation[],
  now: number,
): DailyMomentum | null {
  if (!Number.isFinite(now)) return null;
  const byTime = new Map<number, number>();
  for (const row of observations) {
    if (
      !Number.isFinite(row.observedAt) ||
      row.observedAt > now ||
      row.observedAt < now - 66 * HOUR_MS ||
      !Number.isFinite(row.views) ||
      row.views < 0
    ) {
      continue;
    }
    const existing = byTime.get(row.observedAt);
    if (existing !== undefined && existing !== row.views) return null;
    byTime.set(row.observedAt, row.views);
  }
  const sorted = [...byTime]
    .map(([observedAt, views]) => ({ observedAt, views }))
    .sort((a, b) => b.observedAt - a.observedAt);
  const recent = measureViewGrowth(sorted, now, 24, 6);
  if (!recent) return null;
  const previous = measureViewGrowth(
    sorted.filter((row) => row.observedAt <= recent.from),
    recent.from,
    24,
    6,
  );
  if (!previous || previous.to !== recent.from) return null;
  // Counter decreases anywhere inside the measured span invalidate momentum.
  const span = sorted.filter((row) => row.observedAt >= previous.from);
  for (let i = 1; i < span.length; i++) {
    const newer = span[i - 1];
    const older = span[i];
    if (newer && older && newer.views < older.views) return null;
  }
  const changeViewsPerDay = recent.viewsPerDay - previous.viewsPerDay;
  const ratio = previous.viewsPerDay >= 100 ? recent.viewsPerDay / previous.viewsPerDay : null;
  const state =
    ratio === null
      ? 'low_baseline'
      : ratio >= 2 && changeViewsPerDay >= 1000
        ? 'breakout'
        : ratio >= 1.25
          ? 'accelerating'
          : ratio <= 0.8
            ? 'slowing'
            : 'stable';
  return { recent, previous, changeViewsPerDay, ratio, state };
}
