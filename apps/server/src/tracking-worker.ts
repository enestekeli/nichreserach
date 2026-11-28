import type { YouTubeGateway } from '@hype/core';
import type { TrackingQueueRepo } from '@hype/db';

interface Options {
  repo: TrackingQueueRepo;
  gateway: Pick<YouTubeGateway, 'fetchChannelSnapshot'>;
  now: () => number;
  canRun: () => Promise<boolean>;
  onError: (error: unknown) => void;
  autoEnroll: boolean;
}

/** One job per tick; shares the existing gateway and its request governor. */
export class TrackingWorker {
  private timer: ReturnType<typeof setInterval> | undefined;
  private controller: AbortController | undefined;
  private work: Promise<void> | undefined;
  private closed = false;

  constructor(private readonly options: Options) {}

  start(): void {
    if (this.timer || this.closed) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 60_000);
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

  interrupt(): void {
    this.controller?.abort();
  }

  async quiesce(): Promise<void> {
    this.interrupt();
    await this.work;
  }

  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.timer);
    this.interrupt();
    await this.work;
  }

  private async run(controller: AbortController): Promise<void> {
    const { repo, gateway, now, canRun, autoEnroll } = this.options;
    if (!(await canRun()) || controller.signal.aborted) return;
    if (autoEnroll) repo.enrollPool(now());
    const job = repo.next(now());
    if (!job) return;
    const timeout = setTimeout(() => controller.abort(), 60_000);
    try {
      const snapshot = await gateway.fetchChannelSnapshot(job.channelId, controller.signal);
      if (controller.signal.aborted) return;
      if (
        snapshot.channelId !== job.channelId ||
        !snapshot.recentUploads.some(
          (video) => video.kind === 'video' && video.viewsApprox !== null,
        )
      )
        throw new Error('Empty or mismatched channel snapshot');
      repo.success(snapshot, job.intervalHours);
    } catch (error) {
      if (!controller.signal.aborted) {
        repo.failure(
          job.channelId,
          job.failures + 1,
          now(),
          error instanceof Error ? error.message : String(error),
        );
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
