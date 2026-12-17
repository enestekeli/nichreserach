import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineSnapshot } from '@hype/core';
import { DEFAULT_CRAWL_CONFIG, type EventEnvelope } from '@hype/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createStorage, type Storage } from './index.js';
import { createCardCheckpointPersister, createPersistenceSubscriber } from './subscriber.js';

let storage: Storage | null = null;
let dir: string | null = null;

afterEach(() => {
  storage?.close();
  if (dir !== null) rmSync(dir, { recursive: true, force: true });
  storage = null;
  dir = null;
});

describe('kalıcılık abonesi', () => {
  it('eşik altında kalan adayın skor makbuzunu saklar', () => {
    dir = mkdtempSync(join(tmpdir(), 'hype-subscriber-'));
    storage = createStorage({ path: join(dir, 'test.db'), appVersion: '0.1.0' });
    const persist = createPersistenceSubscriber(storage);
    const envelope: EventEnvelope = {
      seq: 1,
      ts: 1_754_500_000_000,
      runId: 'run1',
      event: {
        type: 'video_skipped',
        videoId: 'vid_low',
        title: 'Eşiğin altındaki video',
        stage: 'score',
        reason: 'below_threshold',
        metrics: {
          views: 20_000,
          ageDays: 30,
          vpd: 666,
          channelId: 'UC_low',
          score: {
            scoreType: 'hype',
            hype: 2.4,
            vsr: null,
            z: 1.1,
            projectedViews: 20_000,
            baselineMedian: 8_333,
            baselineN: 8,
            baselineSamples: [8_000, 8_333, 9_000],
            lowConfidence: false,
            lowConfidenceReasons: [],
            channelIsHot: false,
          },
        },
      },
    };

    persist(envelope);
    storage.observations.flush();

    const details = storage.observations.listForRun('run1')[0]?.details;
    expect(details?.score).toMatchObject({
      scoreType: 'hype',
      hype: 2.4,
      baselineMedian: 8_333,
      baselineN: 8,
    });
  });
});

describe('atomic card checkpoints', () => {
  it('rolls back the observation if the cursor write fails, then commits both on retry', () => {
    dir = mkdtempSync(join(tmpdir(), 'hype-card-commit-'));
    storage = createStorage({ path: join(dir, 'test.db'), appVersion: 'test' });
    const config = DEFAULT_CRAWL_CONFIG;
    const snapshot: EngineSnapshot = {
      runId: 'run1',
      config,
      frontier: [],
      budgets: {
        videosScanned: 1,
        channelFetches: 0,
        requestsTotal: 0,
        requestsClassA: 0,
        requestsClassB: 0,
      },
      sessionSeen: ['vid_low'],
      currentSeedId: null,
      currentDepth: 1,
    };
    const commit = createCardCheckpointPersister(storage);
    const decisions = [
      {
        type: 'video_skipped',
        videoId: 'vid_low',
        stage: 'score',
        reason: 'below_threshold',
      },
    ] as const;
    expect(() => commit(snapshot, decisions)).toThrow('Missing checkpoint run');
    expect(storage.observations.listForRun('run1')).toEqual([]);
    storage.runs.create('run1', config, null);
    commit(snapshot, decisions);
    expect(storage.runs.loadSnapshot('run1')).toEqual(snapshot);
    expect(storage.observations.listForRun('run1')).toHaveLength(1);
    commit(snapshot, decisions);
    expect(storage.observations.listForRun('run1')).toHaveLength(1);
  });
});
