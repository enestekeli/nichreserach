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
