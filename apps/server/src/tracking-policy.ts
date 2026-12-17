interface Pressure {
  duePriority: number;
  overdue24h: number;
}

/** A small bounded reserve, never a request cap increase or cooldown override. */
export function trackingPauseMinutes(base: number, pressure?: Pressure | null): number {
  if (!Number.isFinite(base) || base <= 0) return 0;
  if (!pressure) return base;
  return base + (pressure.duePriority >= 20 || pressure.overdue24h >= 20 ? 5 : 0);
}
