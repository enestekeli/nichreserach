import { createHash } from 'node:crypto';
import type { EngineSnapshot } from '@hype/core';
import type { DbHandle } from './client.js';

const FORMAT = 'incremental-seen-v1';

interface SeenEnvelope {
  format: typeof FORMAT;
  seenCount: number;
  seenDigest: string;
  snapshot: EngineSnapshot;
}

function digest(ids: readonly string[]): string {
  return createHash('sha256').update(JSON.stringify(ids)).digest('hex');
}

function envelope(value: unknown): SeenEnvelope | null {
  if (!value || typeof value !== 'object' || !('format' in value)) return null;
  const data = value as SeenEnvelope;
  if (
    data.format !== FORMAT ||
    !Number.isSafeInteger(data.seenCount) ||
    data.seenCount < 0 ||
    !/^[a-f0-9]{64}$/.test(data.seenDigest) ||
    !data.snapshot ||
    !Array.isArray(data.snapshot.sessionSeen) ||
    data.snapshot.sessionSeen.length !== 0
  ) {
    throw new Error('Invalid incremental checkpoint envelope');
  }
  return data;
}

/** No in-memory cursor: an outer transaction rollback cannot advance this writer. */
export class IncrementalCheckpointStore {
  constructor(private readonly raw: DbHandle['raw']) {}

  write(snapshot: EngineSnapshot): number {
    const write = this.raw.transaction(() => {
      const row = this.raw
        .prepare('SELECT frontier_snapshot_json FROM runs WHERE run_id = ?')
        .get(snapshot.runId) as { frontier_snapshot_json: string | null } | undefined;
      if (!row) return 0;
      const previous = envelope(JSON.parse(row.frontier_snapshot_json ?? 'null'));
      const ids = snapshot.sessionSeen;
      const offset = previous?.seenCount ?? 0;
      if (previous) {
        if (ids.length < offset || digest(ids.slice(0, offset)) !== previous.seenDigest) {
          throw new Error('Checkpoint seen IDs are not append-only');
        }
      } else {
        // Only auxiliary rows from a previous format are replaced, never observations.
        this.raw.prepare('DELETE FROM checkpoint_seen WHERE run_id = ?').run(snapshot.runId);
      }
      const append = this.raw.prepare(
        'INSERT INTO checkpoint_seen (run_id, position, video_id) VALUES (?, ?, ?)',
      );
      for (let position = offset; position < ids.length; position++) {
        append.run(snapshot.runId, position, ids[position]);
      }
      const value: SeenEnvelope = {
        format: FORMAT,
        seenCount: ids.length,
        seenDigest: digest(ids),
        snapshot: { ...snapshot, sessionSeen: [] },
      };
      const changes = this.raw
        .prepare('UPDATE runs SET frontier_snapshot_json = ? WHERE run_id = ?')
        .run(JSON.stringify(value), snapshot.runId).changes;
      if (changes !== 1) throw new Error('Missing checkpoint run');
      return changes;
    });
    return write.immediate();
  }

  read(runId: string, value: unknown): EngineSnapshot | null {
    const data = envelope(value);
    if (!data) return value as EngineSnapshot | null;
    if (data.snapshot.runId !== runId) throw new Error('Checkpoint run mismatch');
    const rows = this.raw
      .prepare('SELECT position, video_id FROM checkpoint_seen WHERE run_id = ? ORDER BY position')
      .all(runId) as { position: number; video_id: string }[];
    if (rows.length !== data.seenCount || rows.some((row, i) => row.position !== i)) {
      throw new Error('Incomplete checkpoint seen list');
    }
    const ids = rows.map((row) => row.video_id);
    if (digest(ids) !== data.seenDigest) throw new Error('Checkpoint seen digest mismatch');
    return { ...data.snapshot, sessionSeen: ids };
  }
}
