import { isGatewayError, type YouTubeGateway } from '@hype/core';
import type { TrackingQueueRepo } from '@hype/db';

interface Options {
  repo: TrackingQueueRepo;
  gateway: Pick<YouTubeGateway, 'fetchChannelSnapshot'>;
  now: () => number;
  canRun: () => Promise<boolean>;
  onError: (error: unknown) => void;
  onRestriction?: (kind: 'throttled_soft' | 'login_required' | 'parse_empty') => Promise<void>;
  autoEnroll: boolean;
}

/** One job per tick; shares the existing gateway and its request governor. */
export class TrackingWorker {
  private timer: ReturnType<typeof setInterval> | undefined;
  private controller: AbortController | undefined;
  private work: Promise<void> | undefined;
  private closed = false;
  private nextEnrollmentAt = 0;
  private retryAfter = 0;

  constructor(private readonly options: Options) {}

  start(): void {
    if (this.timer || this.closed) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 10_000);
    this.timer.unref();
  }

  tick(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.work) return this.work;
    const controller = new AbortController();
    this.controller = controller;
    this.work = this.run(controller)
      .catch(this.options.onError)
      .finally(() => {
        this.controller = undefined;
        this.work = undefined;
      });
    return this.work;
  }

  get busy(): boolean {
    return this.work !== undefined;
  }

  interrupt(): void {
    this.controller?.abort();
  }

  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.timer);
    this.interrupt();
    await this.work;
  }

  private async run(controller: AbortController): Promise<void> {
    const { repo, gateway, now, canRun, autoEnroll } = this.options;
    if (now() < this.retryAfter || !(await canRun()) || controller.signal.aborted) return;
    if (autoEnroll && now() >= this.nextEnrollmentAt) {
      repo.enrollPool(now());
      this.nextEnrollmentAt = now() + 5 * 60_000;
    }
    const job = repo.next(now());
    if (!job) return;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 60_000);
    try {
      const snapshot = await gateway.fetchChannelSnapshot(job.channelId, controller.signal);
      if (controller.signal.aborted) {
        if (timedOut) repo.failure(job.channelId, job.failures + 1, now(), 'Tracking timeout');
        return;
      }
      if (
        snapshot.channelId !== job.channelId ||
        !snapshot.recentUploads.some(
          (video) =>
            video.kind === 'video' &&
            (!video.channelId || video.channelId === job.channelId) &&
            video.viewsApprox !== null &&
            Number.isFinite(video.viewsApprox) &&
            video.viewsApprox >= 0,
        )
      )
        throw new Error('Empty or mismatched channel snapshot');
      repo.success(snapshot, job.intervalHours);
    } catch (error) {
      if (!controller.signal.aborted || timedOut) {
        repo.failure(
          job.channelId,
          job.failures + 1,
          now(),
          error instanceof Error ? error.message : String(error),
        );
        const kind = isGatewayError(error) ? error.kind : null;
        if (kind === 'throttled_soft' || kind === 'login_required' || kind === 'parse_empty') {
          this.retryAfter = now() + (kind === 'login_required' ? 45 : 30) * 60_000;
          await this.options.onRestriction?.(kind);
        }
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
