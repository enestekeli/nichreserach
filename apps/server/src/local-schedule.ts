import type { ScheduleStatus } from '@hype/shared';
import type { LocalJobManager } from './local-jobs.js';

const INTERVAL_MINUTES = 30;
const INTERVAL_MS = INTERVAL_MINUTES * 60_000;
type Jobs = Pick<LocalJobManager, 'isActive' | 'start' | 'snapshot'>;

/** Explicit opt-in, local-only scheduling. Never starts a YouTube probe. */
export class LocalSchedule {
  private enabled = false;
  private next: number | null = null;
  private lastId: string | null = null;
  private scheduledId: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly jobs: Jobs,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.tick(), 30_000);
    this.timer.unref();
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.next = enabled ? this.now() : null;
    this.scheduledId = null;
  }

  snapshot(): ScheduleStatus {
    return {
      enabled: this.enabled,
      intervalMinutes: INTERVAL_MINUTES,
      nextRunAt: this.next === null ? null : new Date(this.next).toISOString(),
      lastScheduledJobId: this.lastId,
    };
  }

  tick(): void {
    if (!this.enabled || this.jobs.isActive) return;
    const now = this.now();
    if (this.scheduledId !== null) {
      const job = this.jobs.snapshot();
      const ended = job?.id === this.scheduledId ? Date.parse(job.endedAt ?? '') : NaN;
      this.next = (Number.isFinite(ended) ? Math.min(ended, now) : now) + INTERVAL_MS;
      this.scheduledId = null;
    }
    if (this.next === null || this.next > now) return;
    const job = this.jobs.start('pipeline');
    if (!job) return;
    this.lastId = job.id;
    this.scheduledId = job.id;
    this.next = null;
  }

  close(): void {
    this.setEnabled(false);
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
